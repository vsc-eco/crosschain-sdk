import { expect, it } from 'vitest';

/**
 * Mainnet, read only (MAGI_LIVE=1), nothing is signed. OsaSwap's balance loop
 * asks every 15 s and listens to the page being shown; a bot has no page, and a
 * swap waits for the loop's first answer. One failed balance read must cost
 * about 5 s, and no `document` may be needed.
 */
const LIVE = process.env.MAGI_LIVE === '1';
const USER = process.env.MAGI_LIVE_USER || 'lordbutterfly';

it.skipIf(!LIVE)('one failed balance read: asked again after 5 s, the swap is built', async () => {
	expect(typeof document).toBe('undefined');
	const real = globalThis.fetch;
	let failed = 0;
	globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => {
		const body = typeof init?.body === 'string' ? init.body : '';
		if (body.includes('GetAccountBalance') && failed === 0) {
			failed++;
			throw new TypeError('fetch failed (test)');
		}
		return real(u, init);
	}) as typeof fetch;
	try {
		const { createMagi } = await import('../dist/index.js');
		const magi = createMagi({ network: 'mainnet' });
		await magi.assets();
		const start = performance.now();
		const { ops } = await magi.buildSwap({
			username: USER,
			from: { asset: 'hive', network: 'hive' },
			to: { asset: 'hbd', network: 'hive' },
			amount: '1'
		});
		expect(failed).toBe(1);
		expect(ops.length).toBe(2);
		expect(performance.now() - start).toBeLessThan(13_000);
	} finally {
		globalThis.fetch = real;
	}
});
