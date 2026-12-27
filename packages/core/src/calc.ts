/**
 * OsaSwap's swap arithmetic, unchanged: `calc.ts` is OsaSwap's own file
 * (packages/widget/osaswap/src/lib/calc.ts, copied byte for byte from the
 * OsaSwap commit in packages/widget/osaswap/OSASWAP_COMMIT by
 * scripts/sync-osaswap.mjs). It imports nothing, so it stays pure here.
 *
 * Exported: what OsaSwap's own `pools/swapCalc.ts` re-exports for quoting, plus
 * the bps helpers and the RC sizing the swap path uses. A quote made with these
 * is the quote osaswap.com shows for the same reserves.
 */
export {
	// Fee constants
	STABILIZER_CAP_BPS,
	CLP_SCALE_BPS,
	BPS_SCALE,
	PROTOCOL_FEE_BPS,
	DEX_BASE_ASSET,
	// Safety guard (a swap whose modelled fee is above it is refused)
	SWAP_FEE_GUARD_BPS,
	SWAP_FEE_GUARD_PARITY_BPS,
	swapFeeExceedsGuard,
	swapFeeGuardMessage,
	swapFeeGuardReason,
	swapFeeLabelPct,
	// Quote math
	calculateSwap,
	calculateTwoHopSwap,
	calculateRouteSwap,
	constantProductOut,
	feeBpsOf,
	getOrderedDepths,
	getOrderedDepthsFor,
	slipFeeRuleInForce,
	// Routing math
	buildSwapRoute,
	priceImpactForRoute,
	exceedsPoolDepthForRoute,
	// Readouts
	effectiveRate,
	protocolFeeUsd,
	impactLevel,
	// Basis points
	BPS_PER_UNIT,
	bpsToPct,
	pctToBps,
	feeOfBps,
	netAfterBps,
	netAfterBpsBig,
	MAX_SLIPPAGE_PCT,
	clampSlippagePct,
	// RC sizing
	MAX_RC_LIMIT,
	RC_MARGIN,
	FREE_RC_ALLOWANCE,
	sizeRcLimit,
	btcPayoutSwapMinRc,
	btcPayoutSwapRcLimit,
	hbdSwapRcLimit,
	maxHbdForSwap,
	rcShortfallToHbd,
	SWAP_HBD_MIN_RC,
	SWAP_HBD_CUSTOM_MIN_RC
} from '../../widget/osaswap/src/lib/calc';

export type {
	SlipFeeRule,
	SwapCalcResult,
	SwapHop,
	PoolDepths,
	TypedPoolDepths,
	PoolDepthMap,
	ImpactLevel,
	InsufficientRc,
	RcSizing,
	ActiveConsensus
} from '../../widget/osaswap/src/lib/calc';
