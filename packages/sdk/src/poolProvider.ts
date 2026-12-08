import type { PoolDepths } from '@vsc.eco/crosschain-core';

export interface PoolProvider {
	getPoolDepths(assetA: string, assetB: string): Promise<PoolDepths | null>;
}

const HASURA_PATH = '/v1/graphql';
const NODE_PATH = '/api/v1/graphql';
const NODE_TIMEOUT_MS = 8_000;
const CACHE_TTL = 5_000;

/**
 * Pool depths for a pair, priced on the pool the swap really goes through.
 *
 * The pool is the one the DEX router maps the pair to (router state
 * `pool-{a0}-{a1}`, assets lowercase and alphabetical, set once by the router
 * owner in dex-router-v2 register_pool) and the reserves are that pool's own
 * `r0`/`r1`, both read from a Magi node. Reading them from the indexer let any
 * contract that logs pool_init be taken for the pool, and the indexer's
 * reserves lagged the node's booking (INDEXER-REGISTRY-FIRSTMATCH-1,
 * INDEXER-NODESHARE-MISBOOK-1). The indexer is used only when no node answers.
 * When the router has no pool for the pair, there is none: the router could not
 * swap it.
 */
export function createDefaultPoolProvider(
	gqlUrls?: string | string[],
	indexerUrl?: string,
	routerContractId?: string
): PoolProvider {
	const nodes = (Array.isArray(gqlUrls) ? gqlUrls : gqlUrls ? [gqlUrls] : []).map(
		(u) => u.replace(/\/+$/, '') + NODE_PATH
	);
	const poolIds = new Map<string, string>(); // the router's mapping never changes
	const chainCache = new Map<string, { depths: PoolDepths | null; ts: number }>();
	let cache: { entries: PoolDepths[]; ts: number } | null = null;

	return {
		async getPoolDepths(assetA, assetB) {
			const a = assetA.toLowerCase();
			const b = assetB.toLowerCase();
			const now = Date.now();

			if (routerContractId && nodes.length > 0) {
				const pair = a < b ? `${a}-${b}` : `${b}-${a}`;
				const hit = chainCache.get(pair);
				if (hit && now - hit.ts <= CACHE_TTL) return hit.depths;
				try {
					const depths = await chainPoolDepths(nodes, routerContractId, pair, poolIds);
					chainCache.set(pair, { depths, ts: now });
					return depths;
				} catch {
					// no node answered: fall back to the indexer
				}
			}

			if (!cache || now - cache.ts > CACHE_TTL) {
				const entries = indexerUrl ? await fetchPoolsFromIndexer(indexerUrl) : [];
				cache = entries.length > 0 ? { entries, ts: now } : cache;
			}
			if (!cache || cache.entries.length === 0) return null;
			return (
				cache.entries.find(
					(p) => (p.asset0 === a && p.asset1 === b) || (p.asset0 === b && p.asset1 === a)
				) ?? null
			);
		}
	};
}

/** Tries each node in turn; the one that answers moves to the front, so a
 *  dead node costs its timeout once, not on every quote. */
async function nodeQuery<T>(nodes: string[], query: string): Promise<T> {
	let last: unknown;
	for (const url of [...nodes]) {
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ query }),
				signal: AbortSignal.timeout(NODE_TIMEOUT_MS)
			});
			if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
			const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
			if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('; '));
			if (!body.data) throw new Error(`${url} → no data`);
			const i = nodes.indexOf(url);
			if (i > 0) nodes.unshift(...nodes.splice(i, 1));
			return body.data;
		} catch (err) {
			last = err;
		}
	}
	throw last ?? new Error('no Magi node configured');
}

/** null: the router has no pool for the pair. Throws when no node answers. */
async function chainPoolDepths(
	nodes: string[],
	router: string,
	pair: string,
	poolIds: Map<string, string>
): Promise<PoolDepths | null> {
	let pool = poolIds.get(pair);
	if (!pool) {
		const key = `pool-${pair}`;
		const r = await nodeQuery<{ s: Record<string, string | null> | null }>(
			nodes,
			`{ s: getStateByKeys(contractId: ${JSON.stringify(router)}, keys: [${JSON.stringify(key)}]) }`
		);
		const id = r.s?.[key];
		if (!id) return null;
		pool = id;
		poolIds.set(pair, pool);
	}
	const st = await nodeQuery<{
		n: Record<string, string | null> | null;
		r: Record<string, string | null> | null;
	}>(
		nodes,
		`{ n: getStateByKeys(contractId: ${JSON.stringify(pool)}, keys: ["a0n", "a1n"])
		   r: getStateByKeys(contractId: ${JSON.stringify(pool)}, keys: ["r0", "r1"], encoding: "hex") }`
	);
	const asset0 = st.n?.a0n;
	const asset1 = st.n?.a1n;
	if (!asset0 || !asset1) throw new Error(`pool ${pool} has no asset names in state`);
	const hex = (v: string | null | undefined) => BigInt('0x' + (v && v.length > 0 ? v : '0'));
	return {
		contractId: pool,
		asset0: asset0.toLowerCase(),
		asset1: asset1.toLowerCase(),
		reserve0: hex(st.r?.r0),
		reserve1: hex(st.r?.r1)
	};
}

async function fetchPoolsFromIndexer(indexerUrl: string): Promise<PoolDepths[]> {
	const url = indexerUrl.replace(/\/+$/, '') + HASURA_PATH;
	const query = `{
		dex_pool_registry { pool_contract asset0 asset1 }
		dex_pool_liquidity { pool_contract reserve0 reserve1 }
	}`;
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ query })
	});
	if (!res.ok) return [];
	const body = await res.json();
	const registry = body?.data?.dex_pool_registry ?? [];
	const liquidity = body?.data?.dex_pool_liquidity ?? [];

	const liqMap = new Map<string, { reserve0: number; reserve1: number }>();
	for (const l of liquidity) {
		if (l.pool_contract && l.reserve0 != null && l.reserve1 != null) {
			liqMap.set(l.pool_contract, { reserve0: l.reserve0, reserve1: l.reserve1 });
		}
	}

	const results: PoolDepths[] = [];
	for (const r of registry) {
		const liq = liqMap.get(r.pool_contract);
		if (!liq) continue;
		results.push({
			contractId: r.pool_contract,
			asset0: String(r.asset0).toLowerCase(),
			asset1: String(r.asset1).toLowerCase(),
			reserve0: BigInt(liq.reserve0),
			reserve1: BigInt(liq.reserve1)
		});
	}
	return results;
}
