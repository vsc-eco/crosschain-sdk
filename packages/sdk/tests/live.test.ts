import { beforeAll, describe, expect, it } from 'vitest';
import type { MagiClient } from '../dist/index.js';

/**
 * Mainnet, read only (MAGI_LIVE=1): quotes, checks and built operations from
 * OsaSwap's code against today's pools. Nothing is signed or broadcast:
 * buildSwap() returns what the wallet would be asked to sign.
 *
 * The account is any Hive account with a HIVE balance; MAGI_LIVE_USER
 * overrides it.
 */
const LIVE = process.env.MAGI_LIVE === '1';
const USER = process.env.MAGI_LIVE_USER || 'lordbutterfly';
const ROUTER = 'vsc1Brvi4YZHLkocYNAFd7Gf1JpsPjzNnv4i45';
const BTC_ADDR = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const ETH_ADDR = '0x1111111111111111111111111111111111111111';

const hive = (asset: string) => ({ asset, network: 'hive' as const });

type Op = [string, Record<string, unknown>];
function routerCall(ops: unknown[]): { json: Record<string, unknown>; payload: Record<string, unknown> } {
	const last = ops[ops.length - 1] as Op;
	expect(last[0]).toBe('custom_json');
	expect(last[1].id).toBe('vsc.call');
	const json = JSON.parse(last[1].json as string);
	return { json, payload: JSON.parse(json.payload) };
}

describe.skipIf(!LIVE)('mainnet, nothing broadcast', () => {
	let magi: MagiClient;
	beforeAll(async () => {
		const { createMagi } = await import('../dist/index.js');
		magi = createMagi({ network: 'mainnet', fee: { account: 'altera.app', bps: 25 } });
	});

	it('assets: the natives and the Magi tokens OsaSwap lists, read live', async () => {
		const a = await magi.assets();
		const symbols = a.map((x) => x.symbol);
		for (const s of ['HIVE', 'HBD', 'BTC', 'ETH', 'USDC']) expect(symbols).toContain(s);
		const custom = a.filter((x) => x.custom);
		expect(custom.length).toBeGreaterThan(0);
		for (const t of custom) {
			expect(t.contractId).toMatch(/^vsc1/);
			expect(t.payoutNetwork).toBe('magi');
		}
	});

	it('quote: fee taken off, min below expected, route through HBD', async () => {
		const q = await magi.quote({ from: hive('hive'), to: { asset: 'btc', network: 'btc' }, amount: '100' });
		expect(q.route).toEqual(['hive', 'hbd', 'btc']);
		expect(q.expectedOutput).toBeGreaterThan(0n);
		expect(q.minAmountOut).toBeLessThan(q.expectedOutput);
		// OsaSwap's applyAlteraFeeBig: the fee floors, so what is left rounds up.
		expect(q.expectedOutput).toBe(q.raw.expectedOutput - (q.raw.expectedOutput * 25n) / 10000n);
		expect(q.minAmountOut).toBe(q.raw.minAmountOut - (q.raw.minAmountOut * 25n) / 10000n);
		expect(q.slippageBps).toBe(100);
	});

	it('refusals OsaSwap gives, in its words', async () => {
		const base = { username: USER, from: hive('hive'), to: hive('hbd'), amount: '1' };
		expect(await magi.check({ ...base, username: undefined })).toBe(
			'Enter a Hive username to receive the output.'
		);
		expect(await magi.check({ ...base, to: hive('hive') })).toBe('Select a different token');
		expect(await magi.check({ ...base, amount: '999999999' })).toBe('Insufficient HIVE balance');
		expect(await magi.check(base)).toBeNull();
		await expect(magi.quote({ ...base, slippageBps: 0 })).rejects.toThrow(/1 to 5000/);
		await expect(magi.quote({ ...base, slippageBps: 5001 })).rejects.toThrow(/1 to 5000/);
		await expect(magi.quote({ ...base, amount: '1.0001' })).rejects.toThrow(/decimal places/);
		await expect(magi.quote({ ...base, amount: '-1' })).rejects.toThrow(/Enter an amount/);
		// Integrators can tell OsaSwap's refusals from other errors.
		const { SwapRefused } = await import('../dist/index.js');
		await expect(magi.quote({ ...base, amount: '0' })).rejects.toBeInstanceOf(SwapRefused);
		// Above Number.MAX_SAFE_INTEGER OsaSwap's amount field empties itself.
		await expect(magi.quote({ ...base, amount: '99999999999999999999' })).rejects.toThrow(/Enter an amount/);
		await expect(magi.quote({ ...base, to: hive('nosuchcoin') })).rejects.toThrow(/isn't a swappable asset/);
	});

	it('buildSwap HIVE -> HBD on Hive: deposit, then the router call with the fee', async () => {
		const { ops, quote } = await magi.buildSwap({ username: USER, from: hive('hive'), to: hive('hbd'), amount: '1' });
		expect(ops).toHaveLength(2);
		const [t, o] = ops[0] as Op;
		expect(t).toBe('transfer');
		expect(o).toMatchObject({ from: USER, to: 'vsc.gateway', amount: '1.000 HIVE' });
		const { json, payload } = routerCall(ops);
		expect(json).toMatchObject({ net_id: 'vsc-mainnet', caller: `hive:${USER}`, contract_id: ROUTER, action: 'execute' });
		expect(payload).toMatchObject({
			type: 'swap',
			asset_in: 'HIVE',
			asset_out: 'HBD',
			amount_in: '1000',
			min_amount_out: String(quote.minAmountOut),
			recipient: `hive:${USER}`,
			destination_chain: 'HIVE',
			beneficiary: 'hive:altera.app',
			ref_bps: 25,
			return_address: { chain: 'HIVE', address: `hive:${USER}` }
		});
	});

	it('buildSwap to Bitcoin and Ethereum names the address and the chain', async () => {
		const btc = routerCall(
			(await magi.buildSwap({ username: USER, from: hive('hive'), to: { asset: 'btc', network: 'btc' }, amount: '300', recipient: BTC_ADDR })).ops
		).payload;
		expect(btc).toMatchObject({ asset_out: 'BTC', recipient: BTC_ADDR, destination_chain: 'BTC' });
		// The most the payout may pay in miner fees is signed with it, as on the site (payoutFeeLimit).
		expect(btc.max_fee).toBeGreaterThan(0);
		expect(btc.max_fee).toBeLessThanOrEqual(Math.ceil(Number(btc.min_amount_out) * 0.55));
		const usdc = routerCall(
			(await magi.buildSwap({ username: USER, from: hive('hive'), to: { asset: 'usdc', network: 'eth' }, amount: '300', recipient: ETH_ADDR })).ops
		).payload;
		expect(usdc).toMatchObject({ asset_out: 'USDC', recipient: ETH_ADDR, destination_chain: 'ETH' });
	});

	it('a bad payout address is refused before anything is built', async () => {
		const req = { username: USER, from: hive('hive'), to: { asset: 'btc', network: 'btc' as const }, amount: '300' };
		expect(await magi.check({ ...req, recipient: 'bc1qnotanaddress' })).not.toBeNull();
		expect(await magi.check({ ...req, recipient: ETH_ADDR })).not.toBeNull();
		await expect(magi.buildSwap({ ...req, recipient: 'bc1qnotanaddress' })).rejects.toThrow();
	});

	it('btcSwapAddress: an address the BTC contract names, bound to the swap', async () => {
		const r = await magi.btcSwapAddress({ to: hive('hive'), amount: '0.001', username: USER });
		expect(r.address).toMatch(/^bc1q[0-9a-z]{38,62}$/);
		expect(r.instruction).toContain('swap_to=');
		expect(r.uri).toBe(`bitcoin:${r.address}?amount=${r.amountBtc}`);
		expect(r.quote.assetIn).toBe('btc');
		await expect(magi.btcSwapAddress({ to: hive('hive'), amount: '0.00001', username: USER })).rejects.toThrow();
	});

	it('a fee account with no Hive account is refused (the fee would reach no one)', async () => {
		const { createMagi } = await import('../dist/index.js');
		const bad = createMagi({ network: 'mainnet', fee: { account: 'zzqqnotreal9', bps: 25 } });
		await expect(bad.quote({ from: hive('hive'), to: hive('hbd'), amount: '1' })).rejects.toThrow(
			/zzqqnotreal9 has no Hive account/
		);
		await expect(bad.buildSwap({ username: USER, from: hive('hive'), to: hive('hbd'), amount: '1' })).rejects.toThrow(
			/has no Hive account/
		);
		// assets() carries no fee, so it still answers.
		expect((await bad.assets()).length).toBeGreaterThan(0);
	});

	it('0.0.x buildQuickSwap gives the same operations as buildSwap', async () => {
		const { CoinAmount } = await import('../dist/index.js');
		const legacy = await magi.buildQuickSwap({
			username: USER,
			assetIn: 'HIVE',
			amountIn: CoinAmount.fromDecimal('1', 'HIVE'),
			assetOut: 'HBD',
			recipient: USER
		});
		const now = await magi.buildSwap({ username: USER, from: hive('hive'), to: hive('hbd'), amount: '1', recipient: USER });
		expect(legacy.referralApplied).toBe(true);
		expect(legacy.preview.hops).toBe(1);
		expect(routerCall(legacy.ops).payload).toEqual(routerCall(now.ops).payload);
	});

	it('from Magi: BTC, USDC and Magi tokens allow the router exactly the input, then swap', async (ctx) => {
		const magiSide = (asset: string) => ({ asset, network: 'magi' as const });
		const ROUTER_SPENDER = `contract:${ROUTER}`;
		let built = 0;
		for (const [asset, amount, raw] of [
			['btc', '0.00005', '5000'],
			['usdc', '0.5', '500000'],
			['3sp', '5000', '5000'],
			['starpro', '0.1', '10000']
		] as const) {
			const b = await magi
				.buildSwap({ username: USER, from: magiSide(asset), to: magiSide('hbd'), amount })
				.catch((e: Error) => e);
			if (b instanceof Error) {
				// The test account may not hold this asset on Magi: that is a balance
				// refusal, never "something other than this swap".
				expect(b.message).toMatch(/Insufficient|balance/i);
				continue;
			}
			built++;
			expect(b.ops.length).toBe(2);
			const approve = b.ops[0] as Op;
			expect(approve[0]).toBe('custom_json');
			const aj = JSON.parse(approve[1].json as string);
			expect(aj.action).toBe('increaseAllowance');
			expect(aj.caller).toBe(`hive:${USER}`);
			const ap = JSON.parse(aj.payload);
			expect(ap.spender).toBe(ROUTER_SPENDER);
			expect(ap.amount).toBe(raw);
			const { payload } = routerCall(b.ops);
			expect(payload.asset_in).toBe(asset.toUpperCase());
			expect(payload.amount_in).toBe(raw);
		}
		if (built === 0) ctx.skip();
	});

	it('0.0.x calls still take @name and hive:name for a Hive payout (buildSwap does not, as the site)', async () => {
		const { CoinAmount } = await import('../dist/index.js');
		const now = await magi.buildSwap({ username: USER, from: hive('hive'), to: hive('hbd'), amount: '1', recipient: USER });
		for (const recipient of [`@${USER}`, `hive:${USER}`, ` ${USER} `]) {
			const legacy = await magi.buildQuickSwap({
				username: USER,
				assetIn: 'HIVE',
				amountIn: CoinAmount.fromDecimal('1', 'HIVE'),
				assetOut: 'HBD',
				recipient
			});
			expect(routerCall(legacy.ops).payload).toEqual(routerCall(now.ops).payload);
		}
		await expect(
			magi.buildSwap({ username: USER, from: hive('hive'), to: hive('hbd'), amount: '1', recipient: `@${USER}` })
		).rejects.toThrow(/without the @/);
		const dep = await magi.getBtcDepositAddress({
			recipient: `@${USER}`,
			assetOut: 'HIVE',
			destinationChain: 'HIVE',
			amount: '0.001'
		});
		expect(dep.raw).toContain(`swap_to=hive%3A${USER}`);
	});
});
