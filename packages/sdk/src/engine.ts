/**
 * The SDK's swap logic: OsaSwap's own modules (packages/widget/osaswap, a byte
 * for byte copy of OsaSwap at the commit in osaswap/OSASWAP_COMMIT), called
 * the way OsaSwap's swap card (sendswap/stages/SwapOptions.svelte), its Review
 * (ReviewSwap.svelte) and its "Send Bitcoin" dialog (BtcSwapDeposit.svelte) call
 * them. Nothing here builds an operation or does swap arithmetic itself:
 *
 * - quotes: the card's pool load (loadPoolsWithRetry) and quote effect;
 * - Hive-signed swaps: OsaSwap's `send()`, with the swap state the card leaves
 *   for Review, through `decideBroadcast` as StepsMachine.initSend does;
 * - Bitcoin-paid swaps: Review's gates, then BtcSwapDeposit's onMount;
 * - `checkSwap`: the reasons the card gives for holding Review, in its words
 *   and its order. `send()` then makes its own checks (fee guard, RC sizing,
 *   recipient) before anything is signed, as it does on osaswap.com.
 *
 * index.ts loads this module only after the network is set and OsaSwap's node
 * probe has run: OsaSwap's modules read both when they are first evaluated.
 */
import { get } from 'svelte/store';
import { send } from '$lib/sendswap/utils/sendUtils';
import { SwapTxState } from '$lib/sendswap/utils/txState.svelte';
import { decideBroadcast } from '$lib/sendswap/utils/broadcastDecision';
import { Coin, Network } from '$lib/sendswap/utils/sendOptions';
import type { Coin as CoinT, Network as NetT } from '$lib/sendswap/utils/sendOptions';
import { CoinAmount } from '$lib/currency/CoinAmount';
import {
	fetchTypedPoolDepths,
	buildSwapRoute,
	calculateRouteSwap,
	exceedsPoolDepthForRoute,
	priceImpactForRoute,
	swapFeeExceedsGuard,
	swapFeeGuardMessage,
	DEX_BASE_ASSET,
	type TypedPoolDepths,
	type SwapHop
} from '$lib/pools/swapCalc';
import { MAX_SLIPPAGE_PCT, pctToBps } from '$lib/calc';
import { fetchCustomTokens, customTokenCoin, type CustomToken } from '$lib/tokens/customTokens';
import { customTokenBalances, refreshCustomTokenBalances } from '$lib/tokens/customTokenBalances';
import {
	applyAlteraFeeBig,
	swapPaysAlteraFee,
	SWAP_CONTRACT_ID,
	SWAP_NEEDS_QUOTE_MESSAGE,
	__osaApplyFee
} from '$lib/magiTransactions/hive/vscOperations/swap';
import {
	buildBtcSwapInstruction,
	requestBtcSwapDepositAddress,
	hiveAccountExists,
	hasBtcSwapMinAmountOut,
	meetsBtcSwapMinimum,
	BTC_SWAP_MINIMUM_MESSAGE,
	checkBtcRefundAddress,
	loginHasBtcRefundAddress
} from '$lib/magiTransactions/bitcoin/swapDeposit';
import {
	validateRecipient,
	recipientHint,
	resolveDestNetwork,
	type RecipientTarget
} from '$lib/sendswap/utils/recipientValidation';
import {
	magiRecipient,
	magiSettlementMismatch,
	sameMagiAccount
} from '$lib/sendswap/utils/magiRecipient';
import { vscGateway, BTC_MAPPING_CONTRACT_ID, EVM_BRIDGE_CONTRACT_ID } from '$lib/constants';
import { vscNetworkId } from '$src/client';
import { toChainUnits } from '$lib/currency/chainAmount';
import { checkReceiverFormat } from '$lib/sendswap/utils/receiverFormat';
import { bridgeMinimum, isBelowMinimum, minimumText } from '$lib/sendswap/utils/bridgeMinimums';
import { estimateBtcUnmapFee } from '$lib/magiTransactions/bitcoin/btcFeeEstimate';
import {
	ethPayoutGasLimit,
	ETH_TRANSFER_GAS,
	fetchEvmPayoutGas,
	gasForLimit,
	MAX_ETH_PAYOUT_GAS
} from '$lib/magiTransactions/eth/payoutFee';
import { payoutFeeLimit } from '$lib/sendswap/utils/payoutFeeLimit';
import { usdPerUnit } from '$lib/currency/convert';
import { withinMs } from '$lib/withinMs';
import { SWAP_HBD_MIN_RC, MAX_RC_LIMIT } from '$lib/calc';
import { isEvmBridgeCoin } from '$lib/magiTransactions/evmBridge';
import { ETH_NETWORK } from '$lib/sendswap/utils/ethNetworkCopy';
import {
	accountBalance,
	evmMinDeposit,
	evmMinWithdrawal,
	evmProofFee,
	getBalanceSmallestUnits,
	getDefaultBalance,
	startAccountPolling,
	stopAccountPolling
} from '$lib/stores/currentBalance';
import type { Auth } from '$lib/auth/store';
import type { Aioha } from '@aioha/aioha';
import { EVM_BRIDGE_ENABLED, numberFormatLanguage } from '$lib/constants';
import { isVscTestnet, getHiveAssetName, getHbdAssetName } from '$src/client';
import { configure, widgetConfig } from 'osaswap-shims/config';
import type {
	AssetInfo,
	BtcSwapAddress,
	BtcSwapRequest,
	Chain,
	Quote,
	Side,
	SignFn,
	SwapRequest
} from './types.js';
import { SwapRefused, signerFailed } from './errors.js';

export { SWAP_CONTRACT_ID };

/** The integrator fee as the widget's config holds it. */
export type FeeConfig = { beneficiary: string | null; bps: number };

export { SwapRefused };

// ---------------------------------------------------------------------------
// One call at a time
// ---------------------------------------------------------------------------

/**
 * OsaSwap keeps the signed-in account's balances in one store and its fee in
 * module bindings, as a page has one login and one fee. Every call here runs
 * after the one before it has finished, with its client's fee applied first,
 * so two clients (two fees, two accounts) in one process never see each
 * other's.
 */
let queue: Promise<unknown> = Promise.resolve();
/** `release` lets the next call start once this one no longer reads the shared
 *  state: a swap calls it when its operations are built and checked, before it
 *  waits for the wallet (a wallet that never answers must not hold every client). */
function serial<T>(fee: FeeConfig, fn: (release: () => void) => Promise<T>): Promise<T> {
	let release: () => void = () => {};
	const freed = new Promise<void>((res) => (release = res));
	const run = queue.then(() => {
		configure({ feeBeneficiary: fee.beneficiary, feeBps: fee.bps });
		__osaApplyFee();
		return fn(release);
	});
	queue = Promise.race([run.catch(() => undefined), freed]);
	return run;
}

export function network(): 'vsc-mainnet' | 'vsc-testnet' {
	return widgetConfig.network;
}

// ---------------------------------------------------------------------------
// Pools and assets (SwapOptions loadPoolsWithRetry, swapAssets, swapRoute)
// ---------------------------------------------------------------------------

type Market = {
	pools: TypedPoolDepths[];
	evmPools: TypedPoolDepths[];
	customTokens: CustomToken[];
	at: number;
};

/** The card re-reads the reserves every 30 s (SWAP-STALE-QUOTE-1, POOL_REFRESH_MS). */
const POOL_REFRESH_MS = 30_000;
let market: Market | null = null;
let loading: Promise<Market> | null = null;

/** SwapOptions loadPoolsWithRetry, as one function: the same reads, the same
 *  merge of the EVM pools, the same drop of a token whose pool does not load. */
async function loadMarketOnce(): Promise<Market> {
	let hiveHbdPool: TypedPoolDepths | null = null;
	let btcHbdPool: TypedPoolDepths | null = null;
	let evmPools: TypedPoolDepths[] = [];
	let customTokens: CustomToken[] = [];
	let customPools: TypedPoolDepths[] = [];
	const maxAttempts = 3;
	for (let attempt = 0; attempt < maxAttempts; attempt++) {
		const [hiveHbd, btcHbd, tokens, evm]: [
			TypedPoolDepths | null,
			TypedPoolDepths | null,
			CustomToken[],
			(TypedPoolDepths | null)[] | null
		] = await Promise.all([
			hiveHbdPool ? null : fetchTypedPoolDepths('HIVE', 'HBD'),
			btcHbdPool ? null : fetchTypedPoolDepths('BTC', 'HBD'),
			customTokens.length ? customTokens : fetchCustomTokens(),
			EVM_BRIDGE_ENABLED && evmPools.length < 2
				? Promise.all([fetchTypedPoolDepths('ETH', 'HBD'), fetchTypedPoolDepths('HBD', 'USDC')])
				: null
		]);
		if (hiveHbd) hiveHbdPool = hiveHbd;
		if (btcHbd) btcHbdPool = btcHbd;
		if (evm) {
			const fresh = evm.filter(
				(d): d is TypedPoolDepths => d != null && d.reserve0 > 0n && d.reserve1 > 0n
			);
			const byPair = new Map(evmPools.map((p) => [`${p.asset0}/${p.asset1}`, p]));
			for (const d of fresh) byPair.set(`${d.asset0}/${d.asset1}`, d);
			evmPools = [...byPair.values()];
		}
		customTokens = tokens;
		if (tokens.length > 0) {
			const depths = await Promise.all(
				tokens.map((t) => fetchTypedPoolDepths(t.symbol, DEX_BASE_ASSET))
			);
			const loaded = depths.filter((d): d is TypedPoolDepths => d != null);
			customPools = loaded;
			const routable = new Set(loaded.flatMap((d) => [d.asset0, d.asset1]));
			customTokens = tokens.filter((t) => routable.has(t.symbol));
		}
		const evmReady = !EVM_BRIDGE_ENABLED || evmPools.length >= 2;
		if (hiveHbdPool && btcHbdPool && evmReady) break;
		if (attempt < maxAttempts - 1) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
	}
	// The card's "pools could not be loaded" banner: a native pool is missing.
	if (!hiveHbdPool || !btcHbdPool) throw new Error('The pools could not be loaded. Try again.');
	return {
		pools: [hiveHbdPool, btcHbdPool, ...evmPools, ...customPools],
		evmPools,
		customTokens,
		at: Date.now()
	};
}

async function loadMarket(): Promise<Market> {
	// A clock that stepped back makes the age negative: reload, never keep.
	const age = market ? Date.now() - market.at : -1;
	if (market && age >= 0 && age < POOL_REFRESH_MS) return market;
	loading ??= loadMarketOnce().finally(() => (loading = null));
	market = await loading;
	return market;
}

/** SwapOptions swapAssets: the natives plus any pool-backed token. */
function swapAssets(m: Market): Set<string> {
	return new Set([
		Coin.hive.value,
		Coin.hbd.value,
		Coin.btc.value,
		...m.evmPools.flatMap((p) => [p.asset0, p.asset1]),
		...m.customTokens.map((t) => t.symbol)
	]);
}

/** SwapOptions swapRoute. */
function routeFor(m: Market, from: string, to: string): SwapHop[] | null {
	return buildSwapRoute(
		from,
		to,
		(a, b) =>
			m.pools.find(
				(p) => (p.asset0 === a && p.asset1 === b) || (p.asset0 === b && p.asset1 === a)
			) ?? null
	);
}

const NATIVES = ['hive', 'hbd', 'btc', 'eth', 'usdc'] as const;

/** The coin OsaSwap uses for `asset`: a native one, or a token's. */
function coinOf(asset: string, m: Market): CoinT | undefined {
	const v = String(asset ?? '')
		.trim()
		.toLowerCase();
	const native = (NATIVES as readonly string[]).includes(v)
		? (Coin as unknown as Record<string, CoinT>)[v]
		: undefined;
	if (native) return native;
	const t = m.customTokens.find((x) => x.symbol === v);
	return t ? customTokenCoin(t) : undefined;
}

const NETWORKS: Record<Chain, NetT> = {
	hive: Network.hiveMainnet,
	magi: Network.magi,
	btc: Network.btcMainnet,
	eth: Network.ethMainnet
};

/** SwapOptions coinDisplayLabel. */
function label(coin: CoinT): string {
	return coin.value === Coin.hive.value
		? getHiveAssetName()
		: coin.value === Coin.hbd.value
			? getHbdAssetName()
			: coin.label;
}

/** SwapOptions chainName. */
function chainName(net: NetT): string {
	switch (net.value) {
		case Network.hiveMainnet.value:
			return 'Hive';
		case Network.btcMainnet.value:
			return 'Bitcoin';
		case Network.ethMainnet.value:
			return 'Ethereum';
		case Network.magi.value:
			return 'Magi';
		default:
			return net.label;
	}
}

/** SwapOptions shortUnits. */
function shortUnits(raw: number, decimalPlaces: number): string {
	return (raw / 10 ** decimalPlaces).toLocaleString(numberFormatLanguage, {
		maximumFractionDigits: Math.min(decimalPlaces, 8)
	});
}

export function assets(fee: FeeConfig): Promise<AssetInfo[]> {
	return serial(fee, async () => {
		const m = await loadMarket();
		const have = swapAssets(m);
		const payout: Record<string, Chain> = {
			hive: 'hive',
			hbd: 'hive',
			btc: 'btc',
			eth: 'eth',
			usdc: 'eth'
		};
		const out: AssetInfo[] = [];
		for (const v of NATIVES) {
			if (!have.has(v)) continue;
			const c = (Coin as unknown as Record<string, CoinT>)[v];
			out.push({
				symbol: label(c),
				asset: v,
				name: c.label,
				decimals: c.decimalPlaces,
				custom: false,
				payoutNetwork: payout[v]
			});
		}
		for (const t of m.customTokens) {
			out.push({
				symbol: t.label,
				asset: t.symbol,
				name: t.name,
				decimals: t.decimals,
				custom: true,
				contractId: t.contractId,
				payoutNetwork: 'magi'
			});
		}
		return out;
	});
}

// ---------------------------------------------------------------------------
// Quotes (SwapOptions quote effect)
// ---------------------------------------------------------------------------

type Resolved = {
	m: Market;
	from: { coin: CoinT; network: NetT };
	to: { coin: CoinT; network: NetT };
	/** The amount as the card reads it: `new CoinAmount(fromAmount, coin).amount`. */
	x: bigint;
	fromAmount: string;
	route: SwapHop[] | null;
	slippageBps: number;
};

/** The card's default (DEFAULT_SLIPPAGE_BPS) and its bounds (clampSlippagePct). */
const DEFAULT_SLIPPAGE_BPS = 100;
const MAX_SLIPPAGE_BPS = pctToBps(MAX_SLIPPAGE_PCT);

function parseAmount(amount: string, coin: CoinT): bigint {
	const s = String(amount ?? '').trim();
	if (!/^\d+(\.\d+)?$/.test(s)) throw new SwapRefused('Enter an amount to swap.');
	// OsaSwap's amount field empties anything above Number.MAX_SAFE_INTEGER
	// (currency/BigInput.svelte, max's default; the swap card passes none).
	if (Number(s) > Number.MAX_SAFE_INTEGER) throw new SwapRefused('Enter an amount to swap.');
	// The router call carries the amount in whole gwei at most (toChainUnits,
	// 10^(decimals - 9)): a finer amount would be signed rounded, sometimes up.
	const keep = Math.min(coin.decimalPlaces, 9);
	if ((s.split('.')[1] ?? '').length > keep)
		throw new SwapRefused(`${label(coin)} has ${keep} decimal places at most.`);
	const n = new CoinAmount(s, coin).amount;
	if (!Number.isFinite(n) || n <= 0) throw new SwapRefused('Enter an amount to swap.');
	return BigInt(n);
}

function side(s: Side | undefined, which: 'from' | 'to'): Side {
	if (!s || typeof s.asset !== 'string' || typeof s.network !== 'string')
		throw new SwapRefused('Pick the asset to swap and the one to receive.');
	if (!(s.network in NETWORKS)) throw new SwapRefused(`Unknown ${which} network "${s.network}".`);
	return s;
}

async function resolve(req: {
	from: Side;
	to: Side;
	amount: string;
	slippageBps?: number;
}): Promise<Resolved> {
	const fromSide = side(req.from, 'from');
	const toSide = side(req.to, 'to');
	const m = await loadMarket();
	const have = swapAssets(m);
	const fromCoin = coinOf(fromSide.asset, m);
	const toCoin = coinOf(toSide.asset, m);
	// send()'s own wording for an asset it cannot use.
	for (const [c, raw] of [
		[fromCoin, fromSide.asset],
		[toCoin, toSide.asset]
	] as const)
		if (!c || !have.has(c.value))
			throw new SwapRefused(
				`${c ? c.label : raw} can't be used here - it isn't a swappable asset on this network.`
			);
	const slippageBps = req.slippageBps ?? DEFAULT_SLIPPAGE_BPS;
	if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > MAX_SLIPPAGE_BPS)
		throw new SwapRefused(`Slippage is in basis points, 1 to ${MAX_SLIPPAGE_BPS}.`);
	const x = parseAmount(req.amount, fromCoin!);
	return {
		m,
		from: { coin: fromCoin!, network: NETWORKS[fromSide.network] },
		to: { coin: toCoin!, network: NETWORKS[toSide.network] },
		x,
		fromAmount: String(req.amount).trim(),
		route: routeFor(m, fromCoin!.value, toCoin!.value),
		slippageBps
	};
}

function quoteOf(r: Resolved, route: SwapHop[]): Quote {
	const result = calculateRouteSwap(r.x, route, r.slippageBps);
	const fee = swapPaysAlteraFee();
	return {
		assetIn: r.from.coin.value,
		assetOut: r.to.coin.value,
		amountIn: r.x,
		expectedOutput: fee ? applyAlteraFeeBig(result.expectedOutput) : result.expectedOutput,
		minAmountOut: fee ? applyAlteraFeeBig(result.minAmountOut) : result.minAmountOut,
		slippageBps: r.slippageBps,
		poolFeeBps: result.feeBps,
		priceImpactPct: priceImpactForRoute(r.x, route),
		route: route.length ? [route[0].assetIn, ...route.map((h) => h.assetOut)] : [],
		raw: {
			expectedOutput: result.expectedOutput,
			minAmountOut: result.minAmountOut,
			baseFee: result.baseFee,
			clpFee: result.clpFee,
			totalFee: result.totalFee,
			feeBps: result.feeBps
		}
	};
}

/** No route once the pools have loaded: the pair has no path through the DEX
 *  (the card shows no quote and holds Review). */
function noRoute(r: Resolved): string {
	return `There is no pool route from ${label(r.from.coin)} to ${label(r.to.coin)}.`;
}

export function quote(fee: FeeConfig, req: SwapRequest | BtcSwapRequest): Promise<Quote> {
	return serial(fee, async () => {
		const r = await resolve(withSource(req));
		if (r.from.coin.value === r.to.coin.value) throw new SwapRefused('Select a different token');
		if (!r.route) throw new SwapRefused(noRoute(r));
		return quoteOf(r, r.route);
	});
}

function withSource(req: SwapRequest | BtcSwapRequest): SwapRequest {
	return 'from' in req ? req : { ...req, from: { asset: 'btc', network: 'btc' } };
}

// ---------------------------------------------------------------------------
// The card's checks: fromErrors, toErrors, reviewBlocker, destError
// (SwapOptions.svelte), in the order the card shows them.
// ---------------------------------------------------------------------------

type Ctx = { username?: string; recipient: string; btcPaid: boolean };

const BTC_DUST_SATS = 546;

async function checks(r: Resolved, ctx: Ctx): Promise<string | null> {
	const { from, to } = r;
	const did = ctx.username ? `hive:${ctx.username}` : undefined;

	// Which sources a Hive login can pay from (send()'s isSwap classes): HIVE or
	// HBD from its Hive wallet, anything from its Magi balance. Bitcoin is paid
	// by sending BTC to an address (btcSwapAddress); Ethereum-paid swaps are not
	// in the SDK yet.
	if (from.network.value === Network.hiveMainnet.value) {
		if (from.coin.value !== Coin.hive.value && from.coin.value !== Coin.hbd.value)
			return `${label(from.coin)} cannot be paid from Hive.`;
	} else if (from.network.value === Network.btcMainnet.value) {
		if (!ctx.btcPaid || from.coin.value !== Coin.btc.value)
			return 'A swap paid with Bitcoin is made with btcSwapAddress().';
	} else if (from.network.value === Network.ethMainnet.value) {
		return 'Swaps paid from Ethereum are not in the SDK yet: use the widget.';
	}

	// Where it settles (destResolution, mainnetDestBlocked).
	const dest = resolveDestNetwork({
		toCoin: to.coin.value,
		choice: to.network.value === Network.magi.value ? 'magi' : 'mainnet',
		recipient: 'address',
		did,
		provider: 'aioha'
	});
	if (dest.network.value !== to.network.value)
		return dest.blocked === 'magi-only-asset'
			? `${label(to.coin)} only exists on the Magi network.`
			: `${label(to.coin)} is paid out on ${chainName(dest.network)}, not on ${chainName(to.network)}.`;

	// ---- fromErrors ----
	if (from.coin.value === to.coin.value) return 'Select a different token';
	// paySideBelowMin
	const paySide = bridgeMinimum(from.coin.value, from.network.value, 'deposit', get(evmMinDeposit), {
		swap: true
	});
	if (isBelowMinimum(Number(r.x), paySide)) {
		const t = minimumText(paySide, from.coin);
		return t
			? `Too small: at least ${t}.`
			: `The ${chainName(from.network)} minimum could not be read. Try again.`;
	}
	if (!r.route) return noRoute(r);
	const route = r.route;
	const exceedsPoolDepth = exceedsPoolDepthForRoute(r.x, route);
	const result = calculateRouteSwap(r.x, route, r.slippageBps);
	const paysFee = swapPaysAlteraFee();
	const shownExpectedOutput = paysFee
		? applyAlteraFeeBig(result.expectedOutput)
		: result.expectedOutput;
	const shownMinAmountOut = paysFee ? applyAlteraFeeBig(result.minAmountOut) : result.minAmountOut;
	// quoteGivesNothing (toAmount is "0") / smallestPayingInput
	if (shownExpectedOutput <= 0n && !exceedsPoolDepth) {
		const least = smallestPayingInput(r, route);
		return least
			? `Too small: at least ${least.toAmountString()} ${label(from.coin)}.`
			: `Too small: you would get 0 ${label(to.coin)}.`;
	}
	// A minimum of 0 lets the swap settle for nothing: refused, like an output of 0.
	if (shownMinAmountOut <= 0n && !exceedsPoolDepth)
		return `Too small: the least you would get rounds to 0 ${label(to.coin)}.`;
	if (ctx.username && !ctx.btcPaid && insufficientBalance(r))
		return `Insufficient ${label(from.coin)} balance`;
	if (exceedsPoolDepth) return 'Not enough pool liquidity';

	// ---- toErrors ----
	// btcPayoutBelowDust, with btcPayoutMinimumText
	if (to.coin.value === Coin.btc.value && to.network.value === Network.btcMainnet.value) {
		const fee = await estimateBtcUnmapFee();
		if (fee && Number(shownMinAmountOut) - fee.minSats <= BTC_DUST_SATS) {
			const min = bridgeMinimum(to.coin.value, to.network.value, 'withdraw', get(evmMinWithdrawal));
			const t =
				min.applies && min.amount != null
					? minimumText({ ...min, amount: min.amount + fee.minSats }, to.coin)
					: null;
			return t ? `Too small: at least ${t}.` : 'Too small to send on Bitcoin after the miner fee.';
		}
	}
	// evmPayout.belowMin
	if (isEvmBridgeCoin(to.coin) && to.network.value === Network.ethMainnet.value) {
		const isUsdc = to.coin.value === Coin.usdc.value;
		const proofFee = isUsdc ? get(evmProofFee).usdc : get(evmProofFee).eth;
		const min = isUsdc ? get(evmMinWithdrawal).usdc : get(evmMinWithdrawal).eth;
		if (min == null) return 'The Ethereum minimum could not be read. Try again.';
		if (Number(shownMinAmountOut) - proofFee < min)
			return `Too small: at least ${shortUnits(min, to.coin.decimalPlaces)} ${label(to.coin)} after fees.`;
	}

	// ---- reviewBlocker / destError: the recipient ----
	const recipientProblem = await recipientCheck(r, ctx, did);
	if (recipientProblem) return recipientProblem;

	// send() refuses this too; the card shows it before Review (SwapFees).
	if (swapFeeExceedsGuard(result.feeBps)) return swapFeeGuardMessage(result.feeBps);
	return null;
}

/** SwapOptions feeLimit: the most a payout on Bitcoin or Ethereum may pay in
 *  fees, signed with the swap as max_fee. undefined: no such payout, or no
 *  limit can be set (the bridge's own rule stands then, as on the site). */
async function feeLimit(r: Resolved, q: Quote, callerDid: string, recipient: string) {
	const { coin, network } = r.to;
	const least = Number(q.minAmountOut);
	const isBtc = coin.value === Coin.btc.value && network.value === Network.btcMainnet.value;
	const isEvm = isEvmBridgeCoin(coin) && network.value === Network.ethMainnet.value;
	if (!isBtc && !isEvm) return undefined;
	// No price: the limit goes without its dollar floor, the swap does not wait.
	const price = withinMs(usdPerUnit(coin), 5_000).catch(() => 0);
	if (isBtc) {
		const fee = (await estimateBtcUnmapFee())?.maxSats ?? null;
		return payoutFeeLimit({ coin, amount: least, fee, usdPerUnit: await price }) ?? undefined;
	}
	const isEth = coin.value === Coin.eth.value;
	const gasLimit =
		isEth && /^0x[0-9a-fA-F]{40}$/.test(recipient)
			? await ethPayoutGasLimit(callerDid, recipient, BigInt(least || 1))
			: null;
	const gas = await fetchEvmPayoutGas(callerDid, coin.value, gasLimit);
	const proofFee = isEth ? get(evmProofFee).eth : get(evmProofFee).usdc;
	return (
		payoutFeeLimit({ coin, amount: least - proofFee, ...gasForLimit(gas), usdPerUnit: await price }) ??
		undefined
	);
}

/** SwapOptions smallestPayingInput. */
function smallestPayingInput(r: Resolved, route: SwapHop[]): CoinAmount<CoinT> | null {
	const paysFee = swapPaysAlteraFee();
	const out = (x: bigint) => {
		const v = calculateRouteSwap(x, route, r.slippageBps).expectedOutput;
		return paysFee ? applyAlteraFeeBig(v) : v;
	};
	const start = new CoinAmount(r.fromAmount, r.from.coin).amount;
	let lo = BigInt(Number.isFinite(start) && start > 0 ? Math.floor(start) : 0);
	let hi = lo > 0n ? lo * 2n : 1n;
	for (let i = 0; out(hi) <= 0n; i++) {
		if (i > 64 || exceedsPoolDepthForRoute(hi, route)) return null;
		lo = hi;
		hi *= 2n;
	}
	while (hi - lo > 1n) {
		const mid = (lo + hi) / 2n;
		if (out(mid) > 0n) hi = mid;
		else lo = mid;
	}
	return new CoinAmount(Number(hi), r.from.coin, true);
}

/** SwapOptions insufficientBalance, for a Hive login (paying from Hive or Magi). */
function insufficientBalance(r: Resolved): boolean {
	const { coin, network } = r.from;
	const isCustom = r.m.customTokens.some((t) => t.symbol === coin.value);
	const snap = get(accountBalance);
	if (!isCustom && network.value !== Network.magi.value) {
		const known = (snap.connectedBal as Record<string, number | undefined> | undefined)?.[
			coin.value
		];
		if (typeof known !== 'number') return false;
	}
	const bal = isCustom
		? (get(customTokenBalances).bal[coin.value] ?? 0)
		: getBalanceSmallestUnits(snap, coin, network);
	if (bal <= 0) return true;
	const inputNum = new CoinAmount(r.fromAmount, coin).toNumber();
	const balNum = new CoinAmount(bal, coin, true).toNumber();
	return inputNum > balNum;
}

/** SwapOptions recipientTarget. */
function recipientTargetOf(r: Resolved): RecipientTarget {
	if (r.to.network.value === Network.magi.value) return 'magi';
	if (r.to.network.value === Network.ethMainnet.value) return 'eth';
	return r.to.coin.value === Coin.btc.value ? 'btc' : 'hive';
}

/** reviewBlocker's empty-field line, then destError (destCheck, recipientError,
 *  hiveNameCheck), as the card says them. */
async function recipientCheck(
	r: Resolved,
	ctx: Ctx,
	did: string | undefined
): Promise<string | null> {
	const { to } = r;
	const addr = ctx.recipient.trim();
	const target = recipientTargetOf(r);
	if (!addr) return `Enter ${recipientHint(target)} to receive the output.`;
	const destCheck = validateRecipient(addr, target, { testnet: isVscTestnet() });
	if (!destCheck.ok) return destCheck.reason;
	// recipientError
	if (addr.startsWith('@')) return `Type the name without the @: ${addr.replace(/^@+/, '')}`;
	if (to.network.value === Network.magi.value) {
		const m = magiRecipient(addr, isVscTestnet());
		if (!m.ok) return m.error;
		const mismatch = magiSettlementMismatch({
			toCoin: to.coin.value,
			recipient: addr,
			ownDid: did,
			btcTestnet: isVscTestnet()
		});
		if (mismatch) return mismatch;
	} else if (to.network.value === Network.hiveMainnet.value) {
		const m = magiRecipient(addr, isVscTestnet());
		if (!(m.ok && m.did.startsWith('hive:'))) return 'Enter a Hive account to receive on Hive.';
	} else if (to.network.value === Network.btcMainnet.value) {
		const f = checkReceiverFormat({
			address: addr,
			toCoin: Coin.btc.value,
			isEvmPayout: false,
			ethNetworkLabel: ETH_NETWORK,
			testnet: isVscTestnet()
		});
		if (!f.ok) return f.reason;
	} else if (to.network.value === Network.ethMainnet.value) {
		const f = checkReceiverFormat({
			address: addr,
			toCoin: to.coin.value,
			isEvmPayout: true,
			ethNetworkLabel: ETH_NETWORK,
			testnet: isVscTestnet()
		});
		if (!f.ok)
			return /^0x[0-9a-fA-F]{40}$/.test(addr)
				? 'Not a valid Ethereum address: its checksum does not match, so a character is wrong. Paste it again.'
				: f.reason;
	}
	// hiveNameCheck: a payout to a name Hive has no account for reverts. Kept on
	// Magi it does not revert: it credits hive:<name>, which whoever registers
	// the name then holds, so a Hive name on Magi is checked too. Not
	// the signing account itself (the default recipient): it exists, and the
	// site checks only a name the user typed.
	const onMagi = to.network.value === Network.magi.value ? magiRecipient(addr, isVscTestnet()) : null;
	const magiHive =
		!!onMagi?.ok && onMagi.did.startsWith('hive:') && !(did && sameMagiAccount(onMagi.did, did));
	if (target === 'hive' || magiHive) {
		let present: boolean;
		try {
			present = await hiveAccountExists(addr);
		} catch {
			return 'Could not check that Hive account. Try again.';
		}
		if (!present)
			return `There is no Hive account ${addr.replace(/^hive:/, '').replace(/^@/, '')}.`;
	}
	return null;
}

// ---------------------------------------------------------------------------
// The account (OsaSwap's authed layout polls it; the SDK reads it once a call)
// ---------------------------------------------------------------------------

function authFor(username: string, aioha?: Aioha): Auth {
	return {
		status: 'authenticated',
		value: {
			username,
			address: `hive:${username}`,
			did: `hive:${username}`,
			provider: 'aioha',
			aioha,
			logout: async () => {},
			openSettings: () => {}
		}
	};
}

/** One round of OsaSwap's account poll (currentBalance fetchAccountData):
 *  the Magi balances and RC, the Hive wallet, the EVM bridge's floors and
 *  proof fees. Then the account's Magi token balances, as the card loads them. */
async function readAccount(username: string): Promise<void> {
	stopAccountPolling();
	accountBalance.set({ bal: getDefaultBalance(), connectedBal: undefined, loading: true });
	startAccountPolling(authFor(username));
	// performance.now(): a wall clock stepping back would stretch the 20 s by the
	// step, holding the queue that long.
	const deadline = performance.now() + 20_000;
	// OsaSwap's own loop asks every 15 s; a swap that waits for it asks again
	// after 5, so one failed read costs 5 s. A slow first answer still counts.
	let again = performance.now() + 5_000;
	while (get(accountBalance).loading && performance.now() < deadline) {
		await new Promise((r) => setTimeout(r, 100));
		if (!get(accountBalance).loading || performance.now() < again) continue;
		stopAccountPolling();
		startAccountPolling(authFor(username));
		again += 5_000;
	}
	stopAccountPolling();
	if (get(accountBalance).loading)
		throw new Error(`Could not read the balances of ${username}. Try again.`);
	await refreshCustomTokenBalances(`hive:${username}`);
}

function hiveName(raw: string | undefined): string {
	const n = String(raw ?? '')
		.trim()
		.replace(/^hive:/, '')
		.replace(/^@/, '')
		.toLowerCase();
	if (!/^[a-z][a-z0-9.-]{2,15}$/.test(n))
		throw new SwapRefused(`"${raw ?? ''}" is not a Hive account name.`);
	return n;
}

/** SwapOptions prefilledDest: a Hive login's own name, when the payout settles
 *  where that name can be paid (Hive, Magi). */
function defaultRecipient(to: Side, username: string | undefined): string {
	return username && (to.network === 'hive' || to.network === 'magi') ? username : '';
}

/** The card's reason for holding Review, or null when it would open. With a
 *  `username` the account's balances are read, as the card reads the login's. */
export function checkSwap(fee: FeeConfig, req: SwapRequest): Promise<string | null> {
	return serial(fee, async () => {
		const username = req.username ? hiveName(req.username) : undefined;
		const r = await resolve(req);
		if (username) await readAccount(username);
		const recipient = req.recipient ?? defaultRecipient(req.to, username);
		return checks(r, { username, recipient, btcPaid: false });
	}).catch((e) => {
		if (e instanceof SwapRefused) return e.message;
		throw e;
	});
}

// ---------------------------------------------------------------------------
// Hive-signed swaps: OsaSwap's send()
// ---------------------------------------------------------------------------

const BUILD_ONLY = 'osaswap-sdk: built, not broadcast';

/**
 * Build (sign = null) or build and broadcast a swap signed by a Hive account,
 * through OsaSwap's `send()`. The operations are the ones OsaSwap would ask
 * Keychain (or any aioha provider) to sign for the same swap.
 */
export function hiveSwap(
	fee: FeeConfig,
	req: SwapRequest,
	sign: SignFn | null
): Promise<{ ops: unknown[]; keyType: unknown; quote: Quote; txId?: string }> {
	return serial(fee, async (release) => {
		const username = hiveName(req.username);
		const r = await resolve(req);
		await readAccount(username);
		const recipient = (req.recipient ?? defaultRecipient(req.to, username)).trim();
		const problem = await checks(r, { username, recipient, btcPaid: false });
		if (problem) throw new SwapRefused(problem);
		const q = quoteOf(r, r.route!);

		// The swap state as the card leaves it for Review (SwapOptions quote
		// effect and the toUsername effect).
		const st = new SwapTxState();
		st.from = { coin: r.from.coin, network: r.from.network };
		st.to = { coin: r.to.coin, network: r.to.network };
		st.fromAmount = r.fromAmount;
		st.slippageBps = r.slippageBps;
		st.expectedOutput = q.raw.expectedOutput.toString();
		st.minAmountOut = q.raw.minAmountOut.toString();
		st.swapBaseFee = q.raw.baseFee.toString();
		st.swapClpFee = q.raw.clpFee.toString();
		st.swapTotalFee = q.raw.totalFee.toString();
		st.swapFeeBps = q.raw.feeBps;
		st.toAmount = new CoinAmount(Number(q.expectedOutput), r.to.coin, true).toAmountString();
		st.toUsername = recipient;
		st.payoutFeeLimit = await feeLimit(r, q, `hive:${username}`, recipient);

		let ops: unknown[] | null = null;
		let keyType: unknown;
		let txId: string | undefined;
		let wrongOps: string | null = null;
		let signed = false;
		let signerError: { e: unknown } | null = null;
		const aioha = {
			async signAndBroadcastTx(operations: unknown[], key: unknown) {
				ops = operations;
				keyType = key;
				// Checked BEFORE the signer sees anything: what reaches it must be
				// this swap and nothing else (see opsProblem).
				wrongOps = opsProblem(operations, r, username, recipient, q, fee, st.payoutFeeLimit?.maxFee);
				if (wrongOps) return { success: false, error: wrongOps };
				if (!sign) return { success: false, error: BUILD_ONLY };
				release();
				try {
					txId = await sign(operations, key);
					signed = true;
					return { success: true, result: txId };
				} catch (e) {
					signerError = { e };
					return { success: false, error: e instanceof Error ? e.message : String(e) };
				}
			}
		} as unknown as Aioha;

		const decision = decideBroadcast(st, 'swap');
		if (decision.action === 'error') throw new SwapRefused(decision.message);
		if (decision.action !== 'send') throw new SwapRefused('This pair is not swapped through Magi.');
		let lastError = '';
		let res: unknown;
		try {
			res = await send(st, authFor(username, aioha), decision.intermediary, (s, isError) => {
				if (isError) lastError = s;
			});
		} catch (e) {
			// After the signer returned an id the swap is out: what send() does
			// next (its pending-tx write) must not turn that into a failure.
			if (!txId && !signerError) throw e;
			res = null;
		}
		const built = ops as unknown[] | null;
		if (wrongOps) throw new SwapRefused(wrongOps);
		if (!built)
			throw new SwapRefused(lastError || (res instanceof Error ? res.message : 'Nothing was built.'));
		// Once the signer answered success the swap was broadcast: never a
		// SwapRefused (it reads as not done and invites a second swap).
		if (sign && signed && !txId)
			throw new Error('The swap was broadcast, but the wallet returned no transaction id: check the account history before trying again.');
		// The signer itself failed: it may have broadcast first (signerFailed).
		if (sign && signerError) throw signerFailed((signerError as { e: unknown }).e);
		if (sign && res instanceof Error && !signed) throw new SwapRefused(res.message);
		if (sign && !txId) throw new SwapRefused(lastError || 'The signer returned no transaction id.');
		return { ops: built, keyType, quote: q, txId };
	});
}

const NOT_THIS_SWAP =
	'OsaSwap built something other than this swap (a node read may have failed); nothing was signed. Try again.';

/**
 * Is `ops` exactly the swap that was asked for? send() also builds deposits,
 * transfers and withdrawals, and it picks one when the pair is not on its list
 * of swappable assets at that moment: a token whose router read just failed
 * drops off that list, and send() then builds a plain deposit or transfer of
 * the OUTPUT amount (osaswap.com shows the swap in Review and asks the wallet
 * for that; seen 23.12). So, before the signer is called, the operations must
 * be: for a swap paid from Hive, a transfer of exactly the input to the
 * gateway, then the router call; from Magi, the router call alone. The router
 * call must swap this input for this output, for this amount, to this
 * recipient. Anything else is refused, unsigned.
 */
function opsProblem(
	ops: unknown[],
	r: Resolved,
	username: string,
	recipient: string,
	q: Quote,
	fee: FeeConfig,
	maxFee: string | undefined
): string | null {
	const list = ops as [string, Record<string, unknown>][];
	if (!Array.isArray(list) || list.length < 1 || list.length > 2) return NOT_THIS_SWAP;
	const [type, op] = list[list.length - 1] ?? [];
	if (type !== 'custom_json' || op?.id !== 'vsc.call') return NOT_THIS_SWAP;
	const auths = op.required_auths as unknown;
	if (!Array.isArray(auths) || auths.length !== 1 || auths[0] !== username) return NOT_THIS_SWAP;
	const caller = `hive:${username}`;
	let call: { contract_id?: string; action?: string; caller?: string; payload?: string };
	let p: Record<string, unknown>;
	try {
		call = JSON.parse(String(op.json));
		p = JSON.parse(String(call.payload));
	} catch {
		return NOT_THIS_SWAP;
	}
	const same = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();
	if (call.contract_id !== SWAP_CONTRACT_ID || call.action !== 'execute' || call.caller !== caller)
		return NOT_THIS_SWAP;
	if (p.type !== 'swap' || !same(p.asset_in, r.from.coin.value) || !same(p.asset_out, r.to.coin.value))
		return NOT_THIS_SWAP;
	// The amounts as send() writes them: fromCa = new CoinAmount(fromAmount);
	// amount_in = toChainUnits(fromCa) (swap.ts getHiveSwapOp).
	const fromCa = new CoinAmount(r.fromAmount, r.from.coin);
	if (p.amount_in !== toChainUnits(fromCa)) return NOT_THIS_SWAP;

	// Where the output goes, as send() forms it (sendUtils, destinationChain /
	// destinationRecipient; swap.ts: recipient ?? caller).
	const raw = recipient.trim();
	const net = r.to.network.value;
	let chain: string | undefined;
	let to: string;
	if (net === Network.hiveMainnet.value) {
		chain = 'HIVE';
		to = raw.startsWith('hive:') ? raw : `hive:${raw.replace(/^@/, '')}`;
	} else if (net === Network.btcMainnet.value || net === Network.ethMainnet.value) {
		chain = net === Network.btcMainnet.value ? 'BTC' : 'ETH';
		to = raw;
	} else {
		const m = raw ? magiRecipient(raw, isVscTestnet()) : null;
		if (m && !m.ok) return NOT_THIS_SWAP;
		to = m && m.ok && !sameMagiAccount(m.did, caller) ? m.did : caller;
	}
	if (p.destination_chain !== chain || !to || !same(p.recipient, to)) return NOT_THIS_SWAP;

	// Every other field, as getHiveSwapOp writes it: nothing unknown, the
	// quote's minimum less the client's fee, the client's fee, this network.
	const PAYLOAD_KEYS = ['type', 'version', 'asset_in', 'asset_out', 'amount_in', 'min_amount_out', 'recipient', 'destination_chain', 'payout_gas_limit', 'max_fee', 'beneficiary', 'ref_bps', 'return_address'];
	const CALL_KEYS = ['net_id', 'caller', 'contract_id', 'action', 'payload', 'rc_limit', 'intents'];
	const c2 = call as Record<string, unknown>;
	if (Object.keys(p).some((k) => !PAYLOAD_KEYS.includes(k)) || p.version !== '1.0.0') return NOT_THIS_SWAP;
	if (Object.keys(c2).some((k) => !CALL_KEYS.includes(k)) || c2.net_id !== vscNetworkId) return NOT_THIS_SWAP;
	const rc = c2.rc_limit;
	if (typeof rc !== 'number' || !Number.isInteger(rc) || rc < SWAP_HBD_MIN_RC || rc > MAX_RC_LIMIT) return NOT_THIS_SWAP;
	const feeOn = !!fee.beneficiary && fee.bps > 0;
	if (feeOn ? p.beneficiary !== fee.beneficiary || p.ref_bps !== fee.bps : 'beneficiary' in p || 'ref_bps' in p)
		return NOT_THIS_SWAP;
	const min0 = q.raw.minAmountOut;
	const min = feeOn ? min0 - (min0 * BigInt(fee.bps)) / 10000n : min0;
	if (p.min_amount_out !== min.toString()) return NOT_THIS_SWAP;
	if ('payout_gas_limit' in p) {
		const g = p.payout_gas_limit;
		if (chain !== 'ETH' || r.to.coin.value !== Coin.eth.value || typeof g !== 'number' || !Number.isInteger(g) || g < ETH_TRANSFER_GAS || g > MAX_ETH_PAYOUT_GAS)
			return NOT_THIS_SWAP;
	}
	if (p.max_fee !== (maxFee === undefined ? undefined : Number(maxFee))) return NOT_THIS_SWAP;
	const nativeIn = r.from.coin.value === Coin.hive.value || r.from.coin.value === Coin.hbd.value;
	const fromHive = r.from.network.value === Network.hiveMainnet.value;
	const ra = p.return_address as { chain?: unknown; address?: unknown } | undefined;
	if (fromHive && nativeIn ? !ra || Object.keys(ra).length !== 2 || ra.chain !== 'HIVE' || ra.address !== caller : 'return_address' in p)
		return NOT_THIS_SWAP;
	const wantIntents = nativeIn
		? [{ type: 'transfer.allow', args: { limit: fromCa.toAmountString(true), token: r.from.coin.value } }]
		: [];
	if (JSON.stringify(c2.intents) !== JSON.stringify(wantIntents)) return NOT_THIS_SWAP;

	const head = list.slice(0, -1);
	const native = r.from.coin.value === Coin.hive.value || r.from.coin.value === Coin.hbd.value;
	if (r.from.network.value !== Network.hiveMainnet.value) {
		// From Magi: HIVE/HBD are drawn by the router itself; BTC, ETH, USDC and
		// Magi tokens first allow the router exactly this input (send():
		// getBtcApproveOp, getEvmAssetApproveOp, getTokenApproveOp).
		if (native) return head.length === 0 ? null : NOT_THIS_SWAP;
		if (head.length !== 1) return NOT_THIS_SWAP;
		const [atype, a] = head[0];
		if (atype !== 'custom_json' || a?.id !== 'vsc.call') return NOT_THIS_SWAP;
		const aa = a.required_auths as unknown;
		if (!Array.isArray(aa) || aa.length !== 1 || aa[0] !== username) return NOT_THIS_SWAP;
		let ac: { action?: string; caller?: string; payload?: string; contract_id?: string; intents?: unknown; net_id?: unknown };
		let ap: { spender?: string; amount?: unknown };
		try {
			ac = JSON.parse(String(a.json));
			ap = JSON.parse(String(ac.payload));
		} catch {
			return NOT_THIS_SWAP;
		}
		if (ac.action !== 'increaseAllowance' || ac.caller !== caller) return NOT_THIS_SWAP;
		// The allowance is on the paid asset's own contract (send(): getBtcApproveOp,
		// getEvmAssetApproveOp, getTokenApproveOp with the token's contractId), with
		// no intents: anything else would let another contract move the funds.
		const evm = isEvmBridgeCoin(r.from.coin);
		const own =
			r.from.coin.value === Coin.btc.value
				? BTC_MAPPING_CONTRACT_ID
				: evm
					? EVM_BRIDGE_CONTRACT_ID
					: r.m.customTokens.find((t) => t.symbol === r.from.coin.value)?.contractId;
		if (!own || ac.contract_id !== own || ac.net_id !== vscNetworkId) return NOT_THIS_SWAP;
		if (!Array.isArray(ac.intents) || ac.intents.length !== 0) return NOT_THIS_SWAP;
		// getEvmAssetApproveOp: toChainUnits(fromCa); getBtcApproveOp and
		// getTokenApproveOp: fromCa.amount.
		const allow = isEvmBridgeCoin(r.from.coin) ? toChainUnits(fromCa) : String(fromCa.amount);
		if (ap.spender !== `contract:${SWAP_CONTRACT_ID}` || String(ap.amount) !== allow)
			return NOT_THIS_SWAP;
		return null;
	}
	// Paid from Hive: first the deposit of exactly this input into the
	// caller's own Magi account (deposit.ts), then the call.
	if (!native || head.length !== 1) return NOT_THIS_SWAP;
	const [ttype, t] = head[0];
	if (ttype !== 'transfer' || t?.from !== username || t?.to !== vscGateway) return NOT_THIS_SWAP;
	if (String(t.memo ?? '') !== `to=${username}`) return NOT_THIS_SWAP;
	const sym = r.from.coin.value === Coin.hive.value ? getHiveAssetName() : getHbdAssetName();
	const m3 = /^(\d+)\.(\d{3}) ([A-Z]+)$/.exec(String(t.amount ?? ''));
	if (!m3 || m3[3] !== sym || BigInt(m3[1] + m3[2]) !== BigInt(fromCa.amount)) return NOT_THIS_SWAP;
	return null;
}

// ---------------------------------------------------------------------------
// Bitcoin-paid swaps: ReviewSwap's gates, then BtcSwapDeposit onMount
// ---------------------------------------------------------------------------

export function btcSwapAddress(fee: FeeConfig, req: BtcSwapRequest): Promise<BtcSwapAddress> {
	return serial(fee, async (release) => {
		const username = req.username ? hiveName(req.username) : undefined;
		const r = await resolve(withSource(req));
		// The bridge floors and proof fees an Ethereum payout is checked against
		// come with an account read, as on the card (every login has one). They
		// are global keys of the EVM bridge (pf-eth, pf-usdc, the USDC registry,
		// egl: currentBalance fetchEvmBalances, not exported), so with no account
		// any account's read loads the same values; vsc.gateway always exists.
		if (username) await readAccount(username);
		else if (r.to.network.value === Network.ethMainnet.value) await readAccount('vsc.gateway');
		const recipient = (req.recipient ?? defaultRecipient(req.to, username)).trim();
		const problem = await checks(r, { username, recipient, btcPaid: true });
		if (problem) throw new SwapRefused(problem);
		const q = quoteOf(r, r.route!);
		const minAmountOut = q.raw.minAmountOut.toString();

		// ReviewSwap: btcWalletNeedsQuote, btcSwapBlocked, btcRefundCheck.
		if (!hasBtcSwapMinAmountOut(minAmountOut)) throw new SwapRefused(SWAP_NEEDS_QUOTE_MESSAGE);
		if (!meetsBtcSwapMinimum(Number(r.x))) throw new SwapRefused(BTC_SWAP_MINIMUM_MESSAGE);
		const loginRefundTo = username ? `hive:${username}` : undefined;
		const typedRefund = (req.refundTo ?? '').trim();
		const refundCheck = checkBtcRefundAddress({
			address: typedRefund,
			toNetwork: r.to.network.value,
			testnet: isVscTestnet()
		});
		if (!refundCheck.ok) throw new SwapRefused(refundCheck.reason);
		const refundTo = loginHasBtcRefundAddress(loginRefundTo)
			? loginRefundTo
			: typedRefund || loginRefundTo;

		// BtcSwapDeposit onMount. It passes the login's DID, which only signs the
		// dry-run read of the EVM bridge's vaultInfo (one global value, the same
		// for any caller). On the site every Bitcoin-paid swap has a login; with
		// no account here an existing one stands in, as for readAccount above, so
		// an ETH payout carries the same estimated payout_gas_limit as the site's.
		const callerDid = username ? `hive:${username}` : 'hive:vsc.gateway';
		const payoutGasLimit =
			r.to.network.value === Network.ethMainnet.value &&
			r.to.coin.value === Coin.eth.value &&
			/^0x[0-9a-fA-F]{40}$/.test(recipient)
				? await ethPayoutGasLimit(callerDid, recipient, BigInt(minAmountOut || '1'))
				: null;
		const amount = new CoinAmount(r.fromAmount || '0', Coin.btc);
		const built = buildBtcSwapInstruction({
			recipient,
			toCoin: r.to.coin.value,
			toNetwork: r.to.network.value,
			amountSats: amount.amount,
			refundTo,
			minAmountOut,
			payoutGasLimit,
			payoutMaxFee: (await feeLimit(r, q, callerDid, recipient))?.maxFee,
			testnet: isVscTestnet()
		});
		if (!built.ok) throw new SwapRefused(built.error);
		// The instruction is built and carries this client's fee; what is
		// left (the Hive account read, the mapping bot, the address re-derivation)
		// reads no shared state, so the next call need not wait for the bot.
		release();
		if (r.to.network.value === Network.hiveMainnet.value) {
			let exists: boolean;
			try {
				exists = await hiveAccountExists(built.recipient);
			} catch {
				throw new SwapRefused('Could not check the Hive account. Try again.');
			}
			if (!exists)
				throw new SwapRefused(
					`There is no Hive account ${built.recipient.replace(/^hive:/, '')}.`
				);
		}
		const address = await requestBtcSwapDepositAddress(
			built.instruction,
			isVscTestnet() ? 'testnet' : 'mainnet'
		);
		const btc = amount.toAmountString();
		return {
			address,
			instruction: built.instruction,
			amountBtc: btc,
			uri: `bitcoin:${address}?amount=${btc}`,
			quote: q
		};
	});
}

// ---------------------------------------------------------------------------
// Account reads for the 0.0.x adapters
// ---------------------------------------------------------------------------

export function accountSnapshot(
	fee: FeeConfig,
	username: string
): Promise<{ hive: Record<string, number | undefined>; magi: Record<string, unknown> }> {
	return serial(fee, async () => {
		await readAccount(hiveName(username));
		const s = get(accountBalance);
		return {
			hive: { ...((s.connectedBal ?? {}) as Record<string, number | undefined>) },
			magi: { ...(s.bal as unknown as Record<string, unknown>) }
		};
	});
}

/**
 * Is the fee account a real Hive account? The fee is paid to its Magi balance;
 * a name nobody owns would take every user's fee for no one (and whoever
 * registers the name later could take them). The widget makes the same check
 * before it charges anything. null: the Hive nodes did not agree or did
 * not answer; createMagi then goes on for this call and asks again on the
 * next, so a Hive outage never stops swaps (the widget instead drops the fee).
 */
export async function feeAccountExists(beneficiary: string): Promise<boolean | null> {
	try {
		return await hiveAccountExists(beneficiary);
	} catch {
		return null;
	}
}
