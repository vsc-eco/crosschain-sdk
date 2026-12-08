import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPoolProvider } from '../src/poolProvider.js';

// INDEXER-REGISTRY-FIRSTMATCH-1 / INDEXER-NODESHARE-MISBOOK-1: the pool for a
// pair is the router's, and its reserves are the pool's own state; the
// indexer is only a fallback. The indexer below lists a fake pool first, as
// an un-upgraded indexer can (any contract that logs pool_init is listed).
const ROUTER = 'vsc1Router';
const REAL = 'vsc1RealPool';
const FAKE = 'vsc1FakePool';
const NODE = 'https://node.example';
const DEAD = 'https://dead.example';
const INDEXER = 'https://indexer.example';

function stubNetwork(opts: { nodeDown?: boolean; routerHasPool?: boolean; deadFirst?: boolean } = {}) {
	const calls: string[] = [];
	const fetchMock = vi.fn(async (url: string, init: { body: string }) => {
		calls.push(url);
		const q = JSON.parse(init.body).query as string;
		const json = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
		if (url.startsWith(INDEXER)) {
			return json({
				dex_pool_registry: [
					{ pool_contract: FAKE, asset0: 'btc', asset1: 'hbd' },
					{ pool_contract: REAL, asset0: 'btc', asset1: 'hbd' }
				],
				dex_pool_liquidity: [
					{ pool_contract: FAKE, reserve0: 1, reserve1: 1000000 },
					{ pool_contract: REAL, reserve0: 2350856, reserve1: 1515285 }
				]
			});
		}
		if (url.startsWith(DEAD) || opts.nodeDown) throw new TypeError('fetch failed');
		if (q.includes(ROUTER)) {
			return json({ s: { 'pool-btc-hbd': opts.routerHasPool === false ? null : REAL } });
		}
		if (q.includes(REAL)) {
			// chain r0/r1 as the node returns them with encoding "hex"
			return json({ n: { a0n: 'btc', a1n: 'hbd' }, r: { r0: (2349826).toString(16), r1: (1513412).toString(16) } });
		}
		return json({ s: null });
	});
	vi.stubGlobal('fetch', fetchMock);
	return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('default pool provider', () => {
	it('prices on the pool the router swaps through, with its chain reserves', async () => {
		stubNetwork();
		const p = createDefaultPoolProvider([NODE], INDEXER, ROUTER);
		const d = await p.getPoolDepths('HBD', 'BTC');
		expect(d?.contractId).toBe(REAL);
		expect(d?.reserve0).toBe(2349826n);
		expect(d?.reserve1).toBe(1513412n);
	});

	it('falls back to the indexer only when no node answers', async () => {
		stubNetwork({ nodeDown: true });
		const p = createDefaultPoolProvider([NODE], INDEXER, ROUTER);
		const d = await p.getPoolDepths('hbd', 'btc');
		expect(d?.contractId).toBe(FAKE); // whatever the indexer says: its registry decides
	});

	it('no pool when the router has none for the pair (no indexer fallback)', async () => {
		const calls = stubNetwork({ routerHasPool: false });
		const p = createDefaultPoolProvider([NODE], INDEXER, ROUTER);
		expect(await p.getPoolDepths('hbd', 'btc')).toBeNull();
		expect(calls.some((u) => u.startsWith(INDEXER))).toBe(false);
	});

	it('a dead node is tried once, then the node that answered goes first', async () => {
		const calls = stubNetwork();
		const p = createDefaultPoolProvider([DEAD, NODE], INDEXER, ROUTER);
		await p.getPoolDepths('hbd', 'btc');
		calls.length = 0;
		await new Promise((r) => setTimeout(r, 0));
		const p2 = p; // same provider: pool id cached, reserves cached for 5 s
		expect((await p2.getPoolDepths('btc', 'hbd'))?.contractId).toBe(REAL);
		vi.useFakeTimers({ now: Date.now() + 6_000 });
		await p2.getPoolDepths('btc', 'hbd');
		vi.useRealTimers();
		expect(calls.filter((u) => u.startsWith(DEAD))).toHaveLength(0);
	});

	it('without a router id it behaves as before (indexer only)', async () => {
		stubNetwork();
		const p = createDefaultPoolProvider(undefined, INDEXER);
		expect((await p.getPoolDepths('hbd', 'btc'))?.contractId).toBe(FAKE);
	});
});
