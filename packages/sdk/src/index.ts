/**
 * @vsc.eco/crosschain-sdk: OsaSwap's swaps, without the card.
 *
 * Every quote, check and operation comes from OsaSwap's own code (engine.ts):
 * an integrator gets what osaswap.com would quote, refuse or ask the wallet to
 * sign for the same swap. The integrator's fee goes on every swap, as OsaSwap's
 * own does.
 *
 * One network per process: OsaSwap's modules read it once. The fee, the
 * account and the signer are per client.
 */
import {
	MAINNET_CONFIG,
	TESTNET_CONFIG,
	CoinAmount,
	type MagiConfig,
	type SwapAsset,
	type SwapCalcResult
} from '@vsc.eco/crosschain-core';
import { configure, feeAccountDid, MAX_FEE_BPS } from 'osaswap-shims/config';
import { bounded } from './bound.js';
import type {
	AiohaLike,
	AssetInfo,
	BtcSwapAddress,
	BtcSwapRequest,
	Fee,
	Quote,
	SwapRequest
} from './types.js';

export type * from './types.js';
export { SwapRefused } from './errors.js';
export { MAINNET_CONFIG, TESTNET_CONFIG, CoinAmount };
export type { MagiConfig, SwapAsset, ReferralConfig, SwapCalcResult } from '@vsc.eco/crosschain-core';

export type MagiNetwork = 'mainnet' | 'testnet';

export interface CreateMagiOptions {
	/** Default mainnet. One network per process. */
	network?: MagiNetwork;
	/** Your fee on every swap, or null for none. */
	fee?: Fee | null;
	/** Signs `swap()` and `quickSwap()`. Not needed to quote, check or build. */
	aioha?: AiohaLike;
	/** 0.0.x: `network` and `referral` (as the fee) are read; the rest is not. */
	config?: MagiConfig;
}

type Engine = typeof import('./engine.js');
type FeeConfig = { beneficiary: string | null; bps: number };

let processNetwork: 'vsc-mainnet' | 'vsc-testnet' | null = null;
let engine: Promise<Engine> | null = null;

/** Set the network, run OsaSwap's node probe, then load OsaSwap's modules. */
function loadEngine(net: 'vsc-mainnet' | 'vsc-testnet'): Promise<Engine> {
	if (processNetwork && processNetwork !== net)
		throw new Error(
			`This process already runs the SDK on ${processNetwork}; OsaSwap's modules hold one network per process.`
		);
	processNetwork = net;
	engine ??= (async () => {
		configure({ network: net });
		const { refreshNode } = await import('./nodes.js');
		await Promise.all([refreshNode('vsc'), refreshNode('indexer'), refreshNode('hive')]);
		return import('./engine.js');
	})().catch((e) => {
		engine = null;
		throw e;
	});
	return engine;
}

function feeFrom(fee: Fee | null | undefined): FeeConfig {
	if (!fee) return { beneficiary: null, bps: 0 };
	const beneficiary = feeAccountDid(fee.account);
	if (!beneficiary) throw new Error(`fee.account "${fee.account}" is not a Hive account name.`);
	if (!Number.isInteger(fee.bps) || fee.bps < 1 || fee.bps > MAX_FEE_BPS)
		throw new Error(`fee.bps must be a whole number from 1 to ${MAX_FEE_BPS} (got ${fee.bps}).`);
	return { beneficiary, bps: fee.bps };
}

// ---------------------------------------------------------------------------
// 0.0.x shapes, kept so existing integrations keep working
// ---------------------------------------------------------------------------

export interface QuickSwapInput {
	username: string;
	assetIn: 'HIVE' | 'HBD';
	amountIn: CoinAmount;
	assetOut: SwapAsset;
	/** A Hive name for HIVE/HBD, a Bitcoin address for BTC, a 0x address for ETH/USDC. */
	recipient: string;
	slippageBps?: number;
}

export interface QuickSwapBuildResult {
	/** What to pass to the signer (OsaSwap's operations for this swap). */
	ops: unknown[];
	/** The pool quote, before your fee, as 0.0.x returned it. */
	preview: SwapCalcResult & { hops: 1 | 2 };
	/** True when your fee is on the swap (since 0.1: every swap with a fee set). */
	referralApplied: boolean;
	/** The key type OsaSwap asks the wallet for. */
	keyType: unknown;
	quote: Quote;
}

export interface QuickSwapResult {
	build: QuickSwapBuildResult;
	txId: string;
}

export interface BtcDepositRequest {
	recipient: string;
	assetOut: SwapAsset;
	/** Where the output settles. 'BTC' is not a destination for BTC paid in. */
	destinationChain: 'HIVE' | 'MAGI' | 'ETH';
	/** Required since 0.1: the BTC you will send (decimal), so the swap has a
	 *  minimum output. A swap paid with BTC needs at least 0.0001 BTC. */
	amount: string;
	refundTo?: string;
	slippageBps?: number;
}

export interface BtcDepositResult {
	address: string;
	/** Since 0.1: the instruction the address is bound to. */
	raw: string;
	uri: string;
	quote: Quote;
}

export interface AccountRc {
	account: string;
	amount: bigint;
	blockHeight: bigint;
}

export interface MagiClient {
	config: MagiConfig;
	/** The assets OsaSwap swaps on this network now, Magi tokens included. */
	assets(): Promise<AssetInfo[]>;
	/** OsaSwap's quote for this swap, your fee taken off. */
	quote(req: SwapRequest | BtcSwapRequest): Promise<Quote>;
	/** Why OsaSwap would not let this swap through, in its words; null if it would. */
	check(req: SwapRequest): Promise<string | null>;
	/** The operations OsaSwap would ask the wallet to sign; nothing is signed. */
	buildSwap(req: SwapRequest): Promise<{ ops: unknown[]; keyType: unknown; quote: Quote }>;
	/** Build, sign with `aioha` and broadcast. */
	swap(req: SwapRequest): Promise<{ ops: unknown[]; quote: Quote; txId: string }>;
	/** A Bitcoin address for a swap paid with BTC, checked against the BTC contract. */
	btcSwapAddress(req: BtcSwapRequest): Promise<BtcSwapAddress>;

	/** 0.0.x */
	buildQuickSwap(input: QuickSwapInput): Promise<QuickSwapBuildResult>;
	/** 0.0.x. `keyType` is not read: OsaSwap asks for the key the swap needs. */
	quickSwap(input: QuickSwapInput, keyType?: unknown): Promise<QuickSwapResult>;
	/** 0.0.x, with `amount` now required. */
	getBtcDepositAddress(req: BtcDepositRequest): Promise<BtcDepositResult>;
	/** 0.0.x: the Hive wallet balance in smallest units (HIVE, HBD); null otherwise. */
	getBalance(username: string, asset: SwapAsset): Promise<bigint | null>;
	/** 0.0.x: the account's Magi RC. `account` is `hive:name` or `name`. */
	getAccountRc(account: string): Promise<AccountRc>;
}

function payoutChain(asset: SwapAsset): 'hive' | 'btc' | 'eth' {
	return asset === 'BTC' ? 'btc' : asset === 'ETH' || asset === 'USDC' ? 'eth' : 'hive';
}

function toSwapRequest(input: QuickSwapInput): SwapRequest {
	if (input.amountIn.asset !== input.assetIn)
		throw new Error(`amountIn asset (${input.amountIn.asset}) does not match assetIn (${input.assetIn})`);
	return {
		username: input.username,
		from: { asset: input.assetIn.toLowerCase(), network: 'hive' },
		to: { asset: input.assetOut.toLowerCase(), network: payoutChain(input.assetOut) },
		amount: input.amountIn.toDecimalString(),
		recipient:
			payoutChain(input.assetOut) === 'hive' ? legacyHiveName(input.recipient) : input.recipient,
		slippageBps: input.slippageBps
	};
}

/** 0.0.x took `@name` and `hive:name` for a Hive payout (normalizeRecipient);
 *  OsaSwap's checks want the bare name, so the 0.0.x calls pass that. */
function legacyHiveName(recipient: string): string {
	const t = String(recipient ?? '').trim();
	return t.startsWith('hive:') ? t.slice(5) : t.startsWith('@') ? t.slice(1) : t;
}

export function createMagi(opts: CreateMagiOptions = {}): MagiClient {
	// A wrong value must never fall through to mainnet.
	if (opts.network !== undefined && opts.network !== 'mainnet' && opts.network !== 'testnet')
		throw new Error(`network must be 'mainnet' or 'testnet' (got ${JSON.stringify(opts.network)}).`);
	const cfgNet = opts.config?.network;
	if (cfgNet !== undefined && cfgNet !== 'vsc-mainnet' && cfgNet !== 'vsc-testnet')
		throw new Error(
			`config.network must be 'vsc-mainnet' or 'vsc-testnet' (got ${JSON.stringify(cfgNet)}).`
		);
	const net: 'vsc-mainnet' | 'vsc-testnet' = opts.network
		? opts.network === 'testnet'
			? 'vsc-testnet'
			: 'vsc-mainnet'
		: (cfgNet ?? 'vsc-mainnet');
	if (opts.network && cfgNet && cfgNet !== net)
		throw new Error('network and config.network disagree.');
	const legacyFee = opts.config?.referral
		? { account: opts.config.referral.beneficiary, bps: opts.config.referral.bps }
		: null;
	const fee = feeFrom(opts.fee !== undefined ? opts.fee : legacyFee);
	const base = net === 'vsc-testnet' ? TESTNET_CONFIG : MAINNET_CONFIG;
	const config: MagiConfig = {
		...base,
		referral: fee.beneficiary ? { beneficiary: fee.beneficiary, bps: fee.bps } : null
	};
	const aioha = opts.aioha;
	const e = () => loadEngine(net);
	/** The engine, once the fee account is known to exist (asked once per client). */
	let feeChecked: Promise<void> | null = null;
	const ef = async (): Promise<Engine> => {
		const eng = await e();
		const account = fee.beneficiary;
		if (account) {
			// Only a confirmed yes is kept: a no or an unknown is asked again on the
			// next call (one bad answer must not decide the client's whole life).
			feeChecked ??= eng.feeAccountExists(account).then((ok) => {
				if (ok !== true) feeChecked = null;
				if (ok === false)
					throw new Error(
						`fee.account ${account.replace(/^hive:/, '')} has no Hive account${
							net === 'vsc-testnet' ? ' on the Hive testnet' : ''
						}: a fee paid to it would reach no one. Fix the account, or pass fee: null.`
					);
			});
			// Bounded: a node that never answers must not hold the client (dhive's
			// own 60 s limit is checked only after an error).
			const pending = feeChecked;
			await bounded(pending, 10_000, () => {
				if (feeChecked === pending) feeChecked = null;
				return new Error(
					`The fee account ${account.replace(/^hive:/, '')} could not be checked (Hive did not answer in 10 s). Try again.`
				);
			});
		}
		return eng;
	};

	const signer = () => {
		if (!aioha)
			throw new Error(
				'createMagi was called without `aioha`: pass one to sign, or use buildSwap() and broadcast the operations yourself.'
			);
		return async (ops: unknown[], keyType: unknown): Promise<string> => {
			const res = await aioha.signAndBroadcastTx(ops, keyType);
			// The wallet's code goes with the error: 4001 is the user's own refusal.
			if (!res.success)
				throw Object.assign(new Error(res.error || 'The wallet did not sign.'), {
					code: res.errorCode
				});
			// Broadcast, but no usable id: '' tells hiveSwap the swap went out.
			return typeof res.result === 'string' ? res.result : '';
		};
	};

	const client: MagiClient = {
		config,
		assets: async () => (await e()).assets(fee),
		quote: async (req) => (await ef()).quote(fee, req),
		check: async (req) => (await ef()).checkSwap(fee, req),
		async buildSwap(req) {
			const { ops, keyType, quote } = await (await ef()).hiveSwap(fee, req, null);
			return { ops, keyType, quote };
		},
		async swap(req) {
			const sign = signer();
			const { ops, quote, txId } = await (await ef()).hiveSwap(fee, req, sign);
			return { ops, quote, txId: txId! };
		},
		btcSwapAddress: async (req) => (await ef()).btcSwapAddress(fee, req),

		async buildQuickSwap(input) {
			const { ops, keyType, quote } = await (await ef()).hiveSwap(fee, toSwapRequest(input), null);
			return legacyBuild(ops, keyType, quote, fee);
		},
		async quickSwap(input) {
			const sign = signer();
			const { ops, keyType, quote, txId } = await (await ef()).hiveSwap(fee, toSwapRequest(input), sign);
			return { build: legacyBuild(ops, keyType, quote, fee), txId: txId! };
		},
		async getBtcDepositAddress(req) {
			if (!req.amount)
				throw new Error('getBtcDepositAddress needs `amount` since 0.1 (the swap needs a minimum output).');
			// Exactly these three: anything else (0.0.x also took 'BTC') is refused,
			// never sent to Magi by default.
			const network =
				req.destinationChain === 'HIVE'
					? 'hive'
					: req.destinationChain === 'MAGI'
						? 'magi'
						: req.destinationChain === 'ETH'
							? 'eth'
							: null;
			if (!network)
				throw new Error(
					`destinationChain must be 'HIVE', 'MAGI' or 'ETH' (got ${JSON.stringify(req.destinationChain)}); a swap paid with BTC is not paid out on Bitcoin.`
				);
			const r = await (await ef()).btcSwapAddress(fee, {
				to: { asset: req.assetOut.toLowerCase(), network },
				amount: req.amount,
				recipient: network === 'eth' ? req.recipient : legacyHiveName(req.recipient),
				refundTo: req.refundTo,
				slippageBps: req.slippageBps
			});
			return { address: r.address, raw: r.instruction, uri: r.uri, quote: r.quote };
		},
		async getBalance(username, asset) {
			if (!username) return null;
			if (asset !== 'HIVE' && asset !== 'HBD') return null;
			const snap = await (await e()).accountSnapshot(fee, username);
			const v = snap.hive[asset.toLowerCase()];
			return typeof v === 'number' ? BigInt(v) : null;
		},
		async getAccountRc(account) {
			const name = account.replace(/^hive:/, '');
			const snap = await (await e()).accountSnapshot(fee, name);
			return {
				account: `hive:${name}`,
				amount: BigInt(Number(snap.magi.resource_credits ?? 0)),
				blockHeight: BigInt(Number(snap.magi.last_tx_height ?? 0))
			};
		}
	};
	return client;
}

function legacyBuild(ops: unknown[], keyType: unknown, q: Quote, fee: FeeConfig): QuickSwapBuildResult {
	return {
		ops,
		keyType,
		quote: q,
		referralApplied: !!fee.beneficiary && fee.bps > 0,
		preview: { ...q.raw, hops: q.route.length > 2 ? 2 : 1 } as SwapCalcResult & { hops: 1 | 2 }
	};
}
