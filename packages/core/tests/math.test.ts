import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calculateSwap, calculateTwoHopSwap, slipFeeRuleInForce } from '../src/index.js';
import type { TypedPoolDepths } from '../src/index.js';

/**
 * Core's swap math is OsaSwap's own `calc.ts` (re-exported, not ported), so
 * these fixtures pin what osaswap.com quotes for the same reserves. The fee
 * model, as calc.ts states it (mirroring go-vsc-node incentive-pendulum):
 *
 *   grossOut  = Y − floor(X·Y / (X + x))
 *   protocol  = max(1, floor(grossOut · 8 / 10000)) · 2      (stabilizer cap m = 2.0,
 *                                                             the worst case, so the
 *                                                             quote is a floor)
 *   clp       = max(1, floor(x²·Y / (x + X)²))
 *   rule 'on':   clp leg = max(0, clp − protocol)             (total = max(clp, protocol))
 *   rule 'off':  clp leg = floor(clp · 625 / 10000)
 *   rule 'both': the larger of the two
 *   out       = grossOut − protocol − clp leg
 *   min       = floor(out · (10000 − slippageBps) / 10000)
 *
 * Reserves: the pre-swap state of tx 9a6ad6c7… (100 HBD → BTC at block
 * 105609427): HBD 504_685 (in), BTC 661_105 sats (out), input 100_000 mHBD.
 * The numbers below were worked by hand from the formula above, not read
 * back from the code.
 */
const x = 100_000n;
const X = 504_685n;
const Y = 661_105n;
// grossOut = 661105 − floor(504685·661105 / 604685) = 661105 − 551774 = 109331
// protocol = floor(109331·8/10000) = 87, × 2 = 174
// clp      = floor(100000²·661105 / 604685²) = 18080

describe('calculateSwap (OsaSwap fee model)', () => {
	it("rule 'on' (both networks charge it): total = max(clp, protocol)", () => {
		const r = calculateSwap(x, X, Y, 100, 'on');
		expect(r.baseFee).toBe(174n);
		expect(r.clpFee).toBe(18_080n - 174n);
		expect(r.totalFee).toBe(18_080n);
		expect(r.expectedOutput).toBe(109_331n - 18_080n);
		expect(r.minAmountOut).toBe((91_251n * 9_900n) / 10_000n);
	});

	it("rule 'off': the clp leg is scaled by 625/10000", () => {
		const r = calculateSwap(x, X, Y, 0, 'off');
		expect(r.baseFee).toBe(174n);
		expect(r.clpFee).toBe(1_130n);
		expect(r.expectedOutput).toBe(109_331n - 174n - 1_130n);
		expect(r.minAmountOut).toBe(r.expectedOutput);
	});

	it("rule 'both': the larger clp leg", () => {
		const r = calculateSwap(x, X, Y, 0, 'both');
		expect(r.clpFee).toBe(17_906n);
		expect(r.expectedOutput).toBe(91_251n);
	});

	it('quotes with the rule OsaSwap installs (pools/swapCalc.ts SLIP_FEE_RULE)', () => {
		// Core imports calc.ts alone, so it runs on calc's seed rule. That must be
		// the rule OsaSwap's swapCalc installs, or core quotes differ from the app.
		const src = readFileSync(
			new URL('../../widget/osaswap/src/lib/pools/swapCalc.ts', import.meta.url),
			'utf8'
		);
		const m = src.match(/export const SLIP_FEE_RULE: SlipFeeRule = '(\w+)';/);
		expect(m?.[1]).toBeDefined();
		expect(slipFeeRuleInForce()).toBe(m![1]);
		expect(calculateSwap(x, X, Y, 100)).toEqual(calculateSwap(x, X, Y, 100, m![1] as 'on'));
	});

	it('returns zeros for invalid inputs', () => {
		expect(calculateSwap(0n, 100n, 100n, 100).expectedOutput).toBe(0n);
		expect(calculateSwap(100n, 0n, 100n, 100).expectedOutput).toBe(0n);
		expect(calculateSwap(100n, 100n, 0n, 100).expectedOutput).toBe(0n);
	});

	it('dust: each fee floors at 1 sub-unit, the output never goes below 0', () => {
		// grossOut = 1; protocol floors 0 → 1, × 2 = 2; clp floors 0 → 1, and
		// under 'on' adds nothing above the protocol tier.
		const r = calculateSwap(1n, 10n ** 12n, 10n ** 12n, 0, 'on');
		expect(r.baseFee).toBe(2n);
		expect(r.clpFee).toBe(0n);
		expect(r.expectedOutput).toBe(0n);
		expect(r.minAmountOut).toBe(0n);
	});

	it('slippage is clamped to 0..10000 bps', () => {
		expect(calculateSwap(x, X, Y, 20_000, 'on').minAmountOut).toBe(0n);
		expect(calculateSwap(x, X, Y, -5, 'on').minAmountOut).toBe(91_251n);
	});
});

describe('calculateTwoHopSwap (HIVE → HBD → BTC)', () => {
	// Approximate HIVE/HBD and BTC/HBD reserves of 2026-04-17.
	const hiveHbd: TypedPoolDepths = {
		contractId: 'pool-a',
		asset0: 'hbd',
		asset1: 'hive',
		reserve0: 502_180n,
		reserve1: 8_108_542n
	};
	const btcHbd: TypedPoolDepths = {
		contractId: 'pool-b',
		asset0: 'btc',
		asset1: 'hbd',
		reserve0: 568_858n,
		reserve1: 600_145n
	};

	it('is hop 1 then hop 2 on hop 1’s output, with hop 1’s fee carried apart', () => {
		const r = calculateTwoHopSwap(30_000n, hiveHbd, btcHbd, 'hive', 'hbd', 'btc', 100, 'on');
		const hop1 = calculateSwap(30_000n, 8_108_542n, 502_180n, 0, 'on');
		const hop2 = calculateSwap(hop1.expectedOutput, 600_145n, 568_858n, 100, 'on');
		expect(r.expectedOutput).toBe(hop2.expectedOutput);
		expect(r.minAmountOut).toBe(hop2.minAmountOut);
		expect(r.hop1Fee).toEqual({
			asset: 'hbd',
			baseFee: hop1.baseFee,
			clpFee: hop1.clpFee,
			totalFee: hop1.totalFee
		});
		expect(r.feeBps).toBe(hop1.feeBps + hop2.feeBps);
		expect(r.expectedOutput).toBeGreaterThan(0n);
	});

	it('a pool without the input asset quotes nothing', () => {
		expect(
			calculateTwoHopSwap(30_000n, btcHbd, btcHbd, 'hive', 'hbd', 'btc', 100).expectedOutput
		).toBe(0n);
	});
});
