import { expect, it } from 'vitest';

/**
 * 0.0.x fix 6b14d49: never read from a node that is behind. The SDK runs
 * OsaSwap's own probe before any of OsaSwap's modules load, so a lagging node,
 * even listed first and answering fastest, is never the one quotes come from.
 *
 * Live (MAGI_LIVE=1). The first node of OsaSwap's mainnet list is made to
 * report a block 1000 behind, instantly; every other answer is the real one.
 */
const LIVE = process.env.MAGI_LIVE === '1';
const LAGGING = 'https://api.okinoko.io';

it.skipIf(!LIVE)('a lagging node listed first is never used', async () => {
	const real = globalThis.fetch;
	const after: string[] = [];
	let probed = false;
	// The probe's own two queries go to every node; anything else is a read.
	const isProbe = (body: string) =>
		body.includes('localNodeInfo') || body.includes('query($c:String!,$k:[String!]!){getStateByKeys');
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		const body = typeof init?.body === 'string' ? init.body : '';
		if (url.startsWith(`${LAGGING}/api/v1/graphql`) && body.includes('localNodeInfo')) {
			probed = true;
			const res = await real(input, init);
			const json = (await res.json()) as { data: { localNodeInfo: { last_processed_block: number } } };
			json.data.localNodeInfo.last_processed_block -= 1000;
			return new Response(JSON.stringify(json), { headers: { 'content-type': 'application/json' } });
		}
		if (url.includes('/api/v1/graphql') && !isProbe(body)) after.push(new URL(url).origin);
		return real(input, init);
	}) as typeof fetch;
	try {
		const { createMagi, MAINNET_CONFIG } = await import('../dist/index.js');
		expect(MAINNET_CONFIG.gqlUrls?.[0]).toBe(LAGGING);
		const magi = createMagi({ network: 'mainnet' });
		await magi.assets();
		const q = await magi.quote({
			from: { asset: 'hive', network: 'hive' },
			to: { asset: 'hbd', network: 'hive' },
			amount: '10'
		});
		expect(q.expectedOutput).toBeGreaterThan(0n);
		expect(probed).toBe(true);
		expect(after.length).toBeGreaterThan(0);
		expect(after).not.toContain(LAGGING);
	} finally {
		globalThis.fetch = real;
	}
});
