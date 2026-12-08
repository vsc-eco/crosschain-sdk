/**
 * ALTERA-BTC-BOT-SINGLE-SOURCE-1 (SDK copy): the mapping bot's address is
 * returned only when it is the BTC contract's own address for the instruction,
 * under a generation the contract credits, from vault keys two node operators
 * agree on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAINNET_CONFIG } from '@vsc.eco/crosschain-core';
import {
	btcDepositAddressFor,
	activeVaultKeys,
	btcVaultRead,
	verifyBtcDepositAddress
} from '../src/btcDepositAddress.js';
import { requestBtcDepositAddress } from '../src/mappingBot.js';

// [network, primary, backup, instruction, address] from the contract's own Go
// derivation (btc-mapping-contract f22d2fa mapping.DepositAddress), 12-08.
const GO_VECTORS: [string, string, string, string, string][] = [
	[
		'mainnet',
		'027d904166730f0846ee1a5ccb223d96629ad3979696a0a0a21067ba78535ef56a',
		'03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314',
		'deposit_to=hive:milo-hpr',
		'bc1qsl6vfdx2sxmaxll826q2z8jpntun9ulh49yayfr38nlwrd7l0kzqquf0mt'
	],
	[
		'mainnet',
		'027d904166730f0846ee1a5ccb223d96629ad3979696a0a0a21067ba78535ef56a',
		'03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314',
		'deposit_to=did:pkh:eip155:1:0x6266b79f55A3F0873e6d92FE76D33233ffCcbAeC',
		'bc1ql238gd9egvl3t3cckrmvv8tlup44ekn2nmmhdfua3m54n84ydxlqesum89'
	],
	[
		'mainnet',
		'027d904166730f0846ee1a5ccb223d96629ad3979696a0a0a21067ba78535ef56a',
		'03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314',
		'swap_to=hive%3Aalice&asset_out=hbd&destination_chain=HIVE&refund_to=bc1qf87mytrp3dj9sm2y2yensj3g454n3p6k2t6sr5&min_amount_out=1234',
		'bc1qd73gpgdlz5za50yp4e5uplwkxasx00wtau7tsxy782fx25pvh5lsghxftf'
	],
	[
		'mainnet',
		'033249a854a8049903e5e36e828cfc7f8641e8fb6b04115d167046230fcf903390',
		'03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314',
		'deposit_to=hive:milo-hpr',
		'bc1q4myf2c7mp2cjp7xv3y3kr52vek60yr5tdpewagxrylqe9wrzqq8svatwdj'
	],
	[
		'mainnet',
		'033249a854a8049903e5e36e828cfc7f8641e8fb6b04115d167046230fcf903390',
		'03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314',
		'deposit_to=did:pkh:eip155:1:0x6266b79f55A3F0873e6d92FE76D33233ffCcbAeC',
		'bc1qzr2hq4srna6yvmh2jhcm8xfjhdlgu9sswjf5fekrsptvd06dj5qs2g7g54'
	],
	[
		'mainnet',
		'033249a854a8049903e5e36e828cfc7f8641e8fb6b04115d167046230fcf903390',
		'03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314',
		'swap_to=hive%3Aalice&asset_out=hbd&destination_chain=HIVE&refund_to=bc1qf87mytrp3dj9sm2y2yensj3g454n3p6k2t6sr5&min_amount_out=1234',
		'bc1qxz9arq70k3gzeajx8545kpdzh67zvezwvf2n86lqhj9l4xyflszsvh8mj4'
	],
	[
		'testnet',
		'02a1df7d65f767bc261aabd76903945309857c5483ab77c6d01d4f05fcc57da3ac',
		'0242f9da15eae56fe6aca65136738905c0afdb2c4edf379e107b3b00b98c7fc9f0',
		'deposit_to=hive:milo-hpr',
		'tb1qm3t8sa338hvynus0k7mvjg6elf5mhejv9kwp408ukyefww5v0ersa7zsqk'
	],
	[
		'testnet',
		'02a1df7d65f767bc261aabd76903945309857c5483ab77c6d01d4f05fcc57da3ac',
		'0242f9da15eae56fe6aca65136738905c0afdb2c4edf379e107b3b00b98c7fc9f0',
		'deposit_to=did:pkh:eip155:1:0x6266b79f55A3F0873e6d92FE76D33233ffCcbAeC',
		'tb1qszak5jqkr4kduemj506ddtzsgjquahn2c6pjj22wmpsc3sz5hmdscykvuw'
	],
	[
		'testnet',
		'02a1df7d65f767bc261aabd76903945309857c5483ab77c6d01d4f05fcc57da3ac',
		'0242f9da15eae56fe6aca65136738905c0afdb2c4edf379e107b3b00b98c7fc9f0',
		'swap_to=hive%3Aalice&asset_out=hbd&destination_chain=HIVE&refund_to=bc1qf87mytrp3dj9sm2y2yensj3g454n3p6k2t6sr5&min_amount_out=1234',
		'tb1qu0cs20raumj4wt79etghccu73sgt5n2nszkwhnqt3sgg2dua97xqpsnm9e'
	]
];
const hex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));

// The mainnet BTC contract's vault list on 12-08: gen 0 Inactive, gen 1 Active.
const STATE = {
	v: '00000000027d904166730f0846ee1a5ccb223d96629ad3979696a0a0a21067ba78535ef56a03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e13131404000000000000000000000000000ee370000ee38c00000001033249a854a8049903e5e36e828cfc7f8641e8fb6b04115d167046230fcf90339003aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e1313140100000000000ee357000ee3700000000000000000',
	va: '00000001',
	pubkey: '027d904166730f0846ee1a5ccb223d96629ad3979696a0a0a21067ba78535ef56a',
	backupkey: '03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314'
};
const MILO = 'deposit_to=hive:milo-hpr';
const MILO_GEN1 = 'bc1q4myf2c7mp2cjp7xv3y3kr52vek60yr5tdpewagxrylqe9wrzqq8svatwdj';
const MILO_GEN0 = 'bc1qsl6vfdx2sxmaxll826q2z8jpntun9ulh49yayfr38nlwrd7l0kzqquf0mt';
const STUB = 'bc1qf87mytrp3dj9sm2y2yensj3g454n3p6k2t6sr5';
const HEAD = 112_350_950;
const OKI = 'https://api.okinoko.io';
const TCX = 'https://vsc.techcoderx.com';
const MILO_NODE = 'https://magi.milohpr.com';
const CONFIG = { ...MAINNET_CONFIG, gqlUrls: [OKI, TCX, MILO_NODE] };

type Reply = { block: number; state: Record<string, string | null> } | 'down';
const replies = new Map<string, Reply>();
let botReply = '';
beforeEach(() => {
	replies.clear();
	btcVaultRead.gapMs = 1;
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: { body: string }) => {
			if (url === MAINNET_CONFIG.mappingBotUrl) return new Response(botReply);
			const node = url.replace('/api/v1/graphql', '');
			const body = JSON.parse(init.body);
			expect(body.variables).toEqual({
				c: MAINNET_CONFIG.btcMappingContractId,
				k: ['v', 'va', 'pubkey', 'backupkey']
			});
			const r = replies.get(node) ?? 'down';
			if (r === 'down') throw new TypeError('fetch failed');
			return new Response(
				JSON.stringify({
					data: { localNodeInfo: { last_processed_block: r.block }, getStateByKeys: r.state }
				})
			);
		})
	);
});
afterEach(() => vi.unstubAllGlobals());
const honest = () => {
	replies.set(OKI, { block: HEAD, state: STATE });
	replies.set(MILO_NODE, { block: HEAD, state: STATE });
};

describe('btcDepositAddressFor', () => {
	it('derives what the contract derives (Go vectors, mainnet and testnet)', async () => {
		for (const [net, primary, backup, instruction, address] of GO_VECTORS) {
			const network = net === 'mainnet' ? 'vsc-mainnet' : 'vsc-testnet';
			const keys = { primary: hex(primary), backup: hex(backup) };
			expect(await btcDepositAddressFor(instruction, keys, network)).toBe(address);
		}
	});
});

describe('activeVaultKeys', () => {
	const entry = (gen: number, status: number, primary = STATE.v.slice(8, 74)) =>
		gen.toString(16).padStart(8, '0') +
		primary +
		STATE.v.slice(74, 140) +
		status.toString(16).padStart(2, '0') +
		STATE.v.slice(142, 182);

	it('the active generation only, as the bot derives (live mainnet state: gen 1)', async () => {
		const keys = activeVaultKeys(STATE);
		expect(keys.generation).toBe(1);
		expect(await btcDepositAddressFor(MILO, keys, 'vsc-mainnet')).toBe(MILO_GEN1);
	});

	it('va naming a generation that is not Active, absent from the list, or without keys: refused', () => {
		for (const status of [0, 2, 3, 4, 5])
			expect(() => activeVaultKeys({ ...STATE, v: entry(1, status), va: '00000001' })).toThrow(
				'not active'
			);
		expect(() => activeVaultKeys({ ...STATE, va: '00000002' })).toThrow('not in the vault list');
		expect(() =>
			activeVaultKeys({ ...STATE, v: entry(1, 1, '00'.repeat(33)), va: '00000001' })
		).toThrow('no keys');
		for (const va of [null, '', '01', '0000000001'])
			expect(() => activeVaultKeys({ ...STATE, va })).toThrow('no active generation');
	});

	it('no vault list: the registered pair while gen 0 is active, refused once a later one is (C1)', async () => {
		for (const va of [null, '00000000'])
			expect(
				await btcDepositAddressFor(MILO, activeVaultKeys({ ...STATE, v: null, va }), 'vsc-mainnet')
			).toBe(MILO_GEN0);
		expect(() => activeVaultKeys({ ...STATE, v: null })).toThrow(
			'vault list missing while generation 1 is active'
		);
		expect(() => activeVaultKeys({ ...STATE, v: STATE.v + '00' })).toThrow();
	});
});

describe('verifyBtcDepositAddress / requestBtcDepositAddress', () => {
	it("the bot's address for the active generation is returned", async () => {
		honest();
		expect(await verifyBtcDepositAddress(MILO, MILO_GEN1, CONFIG)).toBe(MILO_GEN1);
	});

	it('R6-INACTIVE-GEN: an older generation still credited until its purge: refused', async () => {
		// Mainnet 12-08: gen 0 Inactive since BTC 975,756, purgeable from 980,076.
		honest();
		await expect(verifyBtcDepositAddress(MILO, MILO_GEN0, CONFIG)).rejects.toThrow(
			"not the Bitcoin contract's address"
		);
		replies.set(OKI, { block: HEAD, state: { ...STATE, v: null } });
		replies.set(MILO_NODE, { block: HEAD, state: { ...STATE, v: null } });
		await expect(verifyBtcDepositAddress(MILO, MILO_GEN0, CONFIG)).rejects.toThrow(
			'no usable active keys'
		);
	});

	it('two nodes of one operator agreeing, the other operators down: refused', async () => {
		const OKI2 = 'https://api2.okinoko.io';
		replies.set(OKI, { block: HEAD, state: STATE });
		replies.set(OKI2, { block: HEAD, state: STATE });
		const cfg = { ...MAINNET_CONFIG, gqlUrls: [OKI, OKI2, TCX, MILO_NODE] };
		await expect(verifyBtcDepositAddress(MILO, MILO_GEN1, cfg)).rejects.toThrow(
			'could not be confirmed by two Magi nodes'
		);
		replies.set(MILO_NODE, { block: HEAD, state: STATE });
		expect(await verifyBtcDepositAddress(MILO, MILO_GEN1, cfg)).toBe(MILO_GEN1);
	});

	it("a hostile bot's address, or junk, is refused", async () => {
		honest();
		for (const bad of [STUB, 'not-a-btc-address'])
			await expect(verifyBtcDepositAddress(MILO, bad, CONFIG)).rejects.toThrow(
				"not the Bitcoin contract's address"
			);
		botReply = `address mapping created: ${STUB} -> x`;
		await expect(
			requestBtcDepositAddress(
				{ recipient: 'alice', assetOut: 'HBD', destinationChain: 'HIVE' },
				CONFIG
			)
		).rejects.toThrow("not the Bitcoin contract's address");
	});

	it('a node naming its own keys, or a single operator: refused', async () => {
		honest();
		replies.set(TCX, { block: HEAD, state: { ...STATE, va: '00000000' } });
		await expect(verifyBtcDepositAddress(MILO, MILO_GEN1, CONFIG)).rejects.toThrow(
			'could not be confirmed by two Magi nodes'
		);
		replies.clear();
		replies.set(OKI, { block: HEAD, state: STATE });
		await expect(verifyBtcDepositAddress(MILO, MILO_GEN1, CONFIG)).rejects.toThrow(
			'could not be confirmed by two Magi nodes'
		);
	});

	it('a stale node is left out when two current operators agree', async () => {
		honest();
		replies.set(TCX, { block: HEAD - 1_500_000, state: { ...STATE, v: null } });
		expect(await verifyBtcDepositAddress(MILO, MILO_GEN1, CONFIG)).toBe(MILO_GEN1);
	});
});
