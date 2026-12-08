import type { MagiConfig } from '@vsc.eco/crosschain-core';

/**
 * The BTC deposit address is checked against the BTC contract's own vault keys.
 *
 * ALTERA-BTC-BOT-SINGLE-SOURCE-1: the mapping bot's reply was returned as the
 * deposit address as given, so a hostile bot, or its host, could hand out its
 * own. The address is now re-derived the way the contract derives the
 * addresses it credits (btc-mapping-contract mapping/init.go
 * depositAddressGenerations + utils.go createP2WSHAddressWithBackup) from vault
 * keys nodes of two operators agree on, and any other address is refused. The
 * same check as Altera's (altera-app magiTransactions/bitcoin/depositAddress.ts).
 */

const NODE_PATH = '/api/v1/graphql';
const FRESH_BLOCKS = 20; // as poolProvider and Altera's node selection
/** Per-node timeout and the retries on a disagreement; tests shorten them. */
export const btcVaultRead = { timeoutMs: 3_000, retries: 2, gapMs: 4_000 };

/** The backup path's relative timelock (constants.go BackupCSVBlocks /
 *  TestnetBackupCSVBlocks) and the address prefix, by network. */
const BTC_NETWORK = {
	'vsc-mainnet': { csvBlocks: 4320, hrp: 'bc' },
	'vsc-testnet': { csvBlocks: 2, hrp: 'tb' }
} as const;

export interface VaultKeys {
	generation: number;
	primary: Uint8Array;
	backup: Uint8Array;
}

export interface BtcVaultState {
	v: string | null;
	va: string | null;
	pubkey: string | null;
	backupkey: string | null;
}

const VAULT_ENTRY_SIZE = 91; // types.go VaultEntrySize
// VaultStatusActive (btcvault): the only status the bot derives new addresses from.
const VAULT_ACTIVE = 1;

/**
 * The key pair new deposit addresses come from, chosen as the honest mapping
 * bot chooses it (go-vsc-node cmd/mapping-bot/mapper/graphql_client.go
 * FetchPublicKeys): the ACTIVE generation (va) when the contract has a vault
 * list, else the registered pair ("pubkey"/"backupkey"). An older generation
 * stays credited only until it is purged, so a saved address of it would stop
 * crediting: it is never returned. Throws where the bot refuses.
 */
export function activeVaultKeys(state: BtcVaultState): VaultKeys {
	const blob = fromHex(state.v);
	const vaBytes = fromHex(state.va);
	const active =
		vaBytes.length === 4 ? new DataView(vaBytes.buffer, vaBytes.byteOffset).getUint32(0) : null;
	if (blob.length === 0) {
		// C1: a rotation always leaves vault entries, so a generation above 0
		// with no list is a broken read; the registered pair is gen 0's.
		if (active !== null && active > 0)
			throw new Error(`vault list missing while generation ${active} is active`);
		const primary = fromHex(state.pubkey);
		const backup = fromHex(state.backupkey);
		if (primary.length !== 33 || backup.length !== 33) throw new Error('no vault keys');
		return { generation: 0, primary, backup };
	}
	if (blob.length % VAULT_ENTRY_SIZE !== 0) throw new Error('vault list is not whole entries');
	if (active === null) throw new Error('vault list present but no active generation (va)');
	for (let i = 0; i < blob.length; i += VAULT_ENTRY_SIZE) {
		const e = blob.subarray(i, i + VAULT_ENTRY_SIZE);
		if (new DataView(e.buffer, e.byteOffset, 4).getUint32(0) !== active) continue;
		if (e[70] !== VAULT_ACTIVE) throw new Error(`generation ${active} is ${e[70]}, not active`);
		const primary = e.slice(4, 37);
		const backup = e.slice(37, 70);
		if (isZero(primary) || isZero(backup)) throw new Error(`generation ${active} has no keys`);
		return { generation: active, primary, backup };
	}
	throw new Error(`active generation ${active} is not in the vault list`);
}

/** The P2WSH address the contract credits for `instruction` under one key pair. */
export async function btcDepositAddressFor(
	instruction: string,
	keys: Pick<VaultKeys, 'primary' | 'backup'>,
	network: MagiConfig['network']
): Promise<string> {
	const { csvBlocks, hrp } = BTC_NETWORK[network];
	const tag = await sha256(new TextEncoder().encode(instruction));
	const script = new Uint8Array([
		0x63, // OP_IF
		33,
		...keys.primary,
		0xad, // OP_CHECKSIGVERIFY
		32,
		...tag,
		0x67, // OP_ELSE
		...scriptNumber(csvBlocks),
		0xb2, // OP_CHECKSEQUENCEVERIFY
		0x75, // OP_DROP
		33,
		...keys.backup,
		0xac, // OP_CHECKSIG
		0x68 // OP_ENDIF
	]);
	return segwitV0Address(hrp, await sha256(script));
}

/**
 * `address` (lower case) if it is the BTC contract's own deposit address for
 * `instruction` under the active generation, the one the honest bot derives
 * from; throws otherwise, and when the vault keys cannot be confirmed by two
 * node operators.
 */
export async function verifyBtcDepositAddress(
	instruction: string,
	address: string,
	config: MagiConfig
): Promise<string> {
	const state = await agreedVaultState(config);
	if (!state)
		throw new Error(
			'The Bitcoin vault keys could not be confirmed by two Magi nodes, so no address is returned.'
		);
	let keys: VaultKeys;
	try {
		keys = activeVaultKeys(state);
	} catch (e) {
		throw new Error(
			`The Bitcoin vault has no usable active keys just now (${(e as Error).message}), so no address is returned.`
		);
	}
	const given = address.trim().toLowerCase();
	if ((await btcDepositAddressFor(instruction, keys, config.network)) !== given)
		throw new Error(
			`The mapping bot's address ${address} is not the Bitcoin contract's address for this deposit.`
		);
	return given;
}

type Answer = { node: string; block: number; value: string };

/** The vault state nodes of two operators agree on: only nodes within
 *  FRESH_BLOCKS of the freshest count, and all of them must agree (a
 *  disagreement is retried, as a rotation lands on nodes a few blocks apart). */
async function agreedVaultState(config: MagiConfig): Promise<BtcVaultState | null> {
	const nodes = [...new Set((config.gqlUrls ?? (config.gqlUrl ? [config.gqlUrl] : [])).map(trim))];
	for (let attempt = 0; attempt <= btcVaultRead.retries; attempt++) {
		if (attempt > 0) await new Promise((r) => setTimeout(r, btcVaultRead.gapMs));
		const settled = await Promise.allSettled(nodes.map((n) => readState(n, config)));
		const answers = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
		if (answers.length === 0) return null;
		const freshest = Math.max(...answers.map((a) => a.block));
		const current = answers.filter((a) => a.block >= freshest - FRESH_BLOCKS);
		if (new Set(current.map((a) => operatorOf(a.node))).size < 2) return null;
		const given = new Set(current.map((a) => a.value));
		if (given.size === 1) return JSON.parse([...given][0]) as BtcVaultState;
	}
	return null;
}

async function readState(node: string, config: MagiConfig): Promise<Answer> {
	const res = await fetch(node + NODE_PATH, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			query: `query BtcVaultKeys($c: String!, $k: [String!]!) {
	localNodeInfo { last_processed_block }
	getStateByKeys(contractId: $c, keys: $k, encoding: "hex")
}`,
			variables: { c: config.btcMappingContractId, k: ['v', 'va', 'pubkey', 'backupkey'] }
		}),
		signal: AbortSignal.timeout(btcVaultRead.timeoutMs)
	});
	const body = (await res.json()) as {
		data?: {
			localNodeInfo?: { last_processed_block?: number };
			getStateByKeys?: Record<string, string | null> | null;
		};
	};
	const block = body?.data?.localNodeInfo?.last_processed_block;
	const s = body?.data?.getStateByKeys;
	if (block == null || !s || typeof s !== 'object') throw new Error(`${node}: no answer`);
	const state: BtcVaultState = {
		v: s.v ?? null,
		va: s.va ?? null,
		pubkey: s.pubkey ?? null,
		backupkey: s.backupkey ?? null
	};
	return { node, block: Number(block), value: JSON.stringify(state) };
}

/** A node's operator: its registrable domain (api.okinoko.io and
 *  api-testnet.okinoko.io are one operator). */
export function operatorOf(node: string): string {
	return new URL(node).hostname.toLowerCase().split('.').slice(-2).join('.');
}

const trim = (u: string) => u.replace(/\/+$/, '');

async function sha256(data: Uint8Array): Promise<Uint8Array> {
	return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(data)));
}

function scriptNumber(n: number): number[] {
	if (n >= 1 && n <= 16) return [0x50 + n]; // OP_1..OP_16
	const bytes: number[] = [];
	for (let x = n; x > 0; x >>= 8) bytes.push(x & 0xff);
	if (bytes[bytes.length - 1] & 0x80) bytes.push(0);
	return [bytes.length, ...bytes];
}

function fromHex(hex: string | null): Uint8Array {
	if (!hex) return new Uint8Array();
	const h = hex.startsWith('0x') ? hex.slice(2) : hex;
	if (!/^([0-9a-fA-F]{2})*$/.test(h)) throw new Error('state is not hex');
	return Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));
}

const isZero = (b: Uint8Array) => b.every((x) => x === 0);

// BIP173 bech32, witness version 0.
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(values: number[]): number {
	const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
	let chk = 1;
	for (const v of values) {
		const top = chk >>> 25;
		chk = ((chk & 0x1ffffff) << 5) ^ v;
		for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i];
	}
	return chk;
}
function hrpExpand(hrp: string): number[] {
	const c = [...hrp].map((ch) => ch.charCodeAt(0));
	return [...c.map((x) => x >>> 5), 0, ...c.map((x) => x & 31)];
}
function toWords(data: Uint8Array): number[] {
	const out: number[] = [];
	let acc = 0;
	let bits = 0;
	for (const b of data) {
		acc = (acc << 8) | b;
		bits += 8;
		while (bits >= 5) {
			bits -= 5;
			out.push((acc >>> bits) & 31);
		}
	}
	if (bits > 0) out.push((acc << (5 - bits)) & 31);
	return out;
}
export function segwitV0Address(hrp: string, program: Uint8Array): string {
	const data = [0, ...toWords(program)];
	const mod = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
	const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
	return hrp + '1' + [...data, ...checksum].map((d) => CHARSET[d]).join('');
}
