import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { osaFetch } from '../shims/fetch';
import { configure } from '../shims/config';
import { nodesFor } from '$lib/nodeSelection/env';

const real = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = real;
});

function capture(text: string, status = 200) {
	const calls: { url: string; init?: RequestInit }[] = [];
	globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
		calls.push({ url: String(url), init });
		return new Response(text, { status });
	}) as typeof fetch;
	return calls;
}

describe("osaFetch: OsaSwap's server routes, answered in the browser", () => {
	it('/api/mapping-bot sends the instruction to the mainnet bot and reads the address', async () => {
		const calls = capture('address mapping exists: bc1qexampleaddress');
		const res = await osaFetch('/api/mapping-bot', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ instruction: 'swap_to=hive%3Aalice', network: 'mainnet' })
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ address: 'bc1qexampleaddress' });
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('https://btc.magi.milohpr.com');
		expect(JSON.parse(String(calls[0].init?.body))).toEqual({ instruction: 'swap_to=hive%3Aalice' });
	});

	it('/api/mapping-bot picks the testnet bot', async () => {
		const calls = capture('address mapping created: tb1qexample');
		await osaFetch('/api/mapping-bot', {
			method: 'POST',
			body: JSON.stringify({ instruction: 'x', network: 'testnet' })
		});
		expect(calls[0].url).toBe('https://btc.testnet.magi.milohpr.com');
	});

	it('/api/mapping-bot refuses an unknown network or an empty instruction', async () => {
		const calls = capture('unused');
		const bad = await osaFetch('/api/mapping-bot', {
			method: 'POST',
			body: JSON.stringify({ instruction: 'x', network: 'regtest' })
		});
		expect(bad.status).toBe(400);
		const empty = await osaFetch('/api/mapping-bot', {
			method: 'POST',
			body: JSON.stringify({ instruction: '', network: 'mainnet' })
		});
		expect(empty.status).toBe(400);
		expect(calls).toHaveLength(0);
	});

	it('/api/mapping-bot does not pass on an answer it cannot read', async () => {
		capture('something else');
		const res = await osaFetch('/api/mapping-bot', {
			method: 'POST',
			body: JSON.stringify({ instruction: 'x', network: 'mainnet' })
		});
		expect(res.status).toBe(502);
	});

	it('/api/gql posts the query to the node in x-gql-upstream, on the service path', async () => {
		const calls = capture(JSON.stringify({ data: { ok: 1 } }));
		const body = JSON.stringify({ query: '{x}' });
		for (const [service, path] of [
			['vsc', '/api/v1/graphql'],
			['indexer', '/v1/graphql']
		]) {
			const res = await osaFetch(`/api/gql?service=${service}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-gql-upstream': 'https://api.okinoko.io/' },
				body
			});
			expect(res.status).toBe(200);
			expect(await res.json()).toEqual({ data: { ok: 1 } });
			expect(calls.at(-1)!.url).toBe(`https://api.okinoko.io${path}`);
			expect(calls.at(-1)!.init?.body).toBe(body);
			expect(calls.at(-1)!.init?.redirect).toBe('error');
		}
	});

	it('/api/gql reads where the runtime has no AbortSignal.any (Safari before 17.4), and a caller abort still reaches the node', async () => {
		const any = AbortSignal.any;
		(AbortSignal as { any?: unknown }).any = undefined;
		try {
			const calls = capture(JSON.stringify({ data: { ok: 1 } }));
			const caller = new AbortController();
			const res = await osaFetch('/api/gql?service=vsc', {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-gql-upstream': 'https://api.okinoko.io' },
				body: JSON.stringify({ query: '{x}' }),
				signal: caller.signal
			});
			expect(res.status).toBe(200);
			expect(await res.json()).toEqual({ data: { ok: 1 } });
			const sent = calls.at(-1)!.init?.signal as AbortSignal;
			expect(sent.aborted).toBe(false);
			caller.abort();
			expect(sent.aborted).toBe(true);
		} finally {
			(AbortSignal as { any?: unknown }).any = any;
		}
	});

	it('/api/gql refuses a node outside OsaSwap’s allowlist, plain http, or no node at all', async () => {
		const calls = capture('{}');
		for (const upstream of ['https://evil.example', 'http://api.okinoko.io', 'https://127.0.0.1', 'https://okinoko.io.evil.example']) {
			const res = await osaFetch('/api/gql?service=vsc', {
				method: 'POST',
				headers: { 'x-gql-upstream': upstream },
				body: '{}'
			});
			expect(res.status).toBe(403);
		}
		expect((await osaFetch('/api/gql?service=vsc', { method: 'POST', body: '{}' })).status).toBe(400);
		expect(
			(await osaFetch('/api/gql?service=other', { method: 'POST', headers: { 'x-gql-upstream': 'https://api.okinoko.io' }, body: '{}' })).status
		).toBe(400);
		expect(calls).toHaveLength(0);
	});

	it('/api/gql does not pass on an answer that is not JSON', async () => {
		capture('<html>bad gateway</html>', 502);
		const res = await osaFetch('/api/gql?service=vsc', {
			method: 'POST',
			headers: { 'x-gql-upstream': 'https://api.okinoko.io' },
			body: '{}'
		});
		expect(res.status).toBe(502);
	});

	it('absolute URLs go out untouched', async () => {
		const calls = capture('ok');
		await osaFetch('https://api.hive.blog/', { method: 'POST', body: '{}' });
		await osaFetch('//cdn.example/x');
		expect(calls.map((c) => c.url)).toEqual(['https://api.hive.blog/', '//cdn.example/x']);
	});

	it('an unknown relative route is a 404, never the host site', async () => {
		const calls = capture('host page');
		const res = await osaFetch('/api/something-else');
		expect(res.status).toBe(404);
		expect(calls).toHaveLength(0);
	});

	it('/api/cryptoprices reads market prices from Hive mainnet even on testnet', async () => {
		configure({ network: 'vsc-testnet' });
		const calls: string[] = [];
		globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
			const u = String(url);
			calls.push(u);
			if (u.includes('coingecko')) return new Response(JSON.stringify({ bitcoin: { usd: 95000 }, hive: { usd: 0.3 } }));
			if (String(init?.body).includes('get_ticker'))
				return new Response(JSON.stringify({ result: { latest: '0.35' } }));
			return new Response('{}');
		}) as typeof fetch;
		try {
			const res = await osaFetch('/api/cryptoprices');
			expect(res.status).toBe(200);
			const body = await res.json();
			expect(body.hive_dollar.usd).toBeCloseTo(0.3 / 0.35, 6);
			const hiveCall = calls.find((u) => !u.includes('coingecko'))!;
			expect(nodesFor('hive', 'vsc-mainnet')).toContain(hiveCall);
			expect(nodesFor('hive', 'vsc-testnet')).not.toContain(hiveCall);
		} finally {
			configure({ network: 'vsc-mainnet' });
		}
	});

	it('/api/cryptoprices reads again when the clock stepped back (never keeps old prices)', async () => {
		let reads = 0;
		globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
			if (String(url).includes('coingecko')) {
				reads++;
				return new Response(JSON.stringify({ bitcoin: { usd: 95000 }, hive: { usd: 0.3 } }));
			}
			if (String(init?.body).includes('get_ticker'))
				return new Response(JSON.stringify({ result: { latest: '0.35' } }));
			return new Response('{}');
		}) as typeof fetch;
		const t0 = Date.now() + 3_600_000; // past any price cached by an earlier test
		const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
		try {
			expect((await osaFetch('/api/cryptoprices')).status).toBe(200);
			expect(reads).toBe(1);
			now.mockReturnValue(t0 - 600_000); // the clock steps back 10 minutes
			expect((await osaFetch('/api/cryptoprices')).status).toBe(200);
			expect(reads).toBe(2);
		} finally {
			now.mockRestore();
		}
	});

	describe('a slow upstream still counts, a hung one ends (OsaSwap: 60 s)', () => {
		/** Answers after `ms` on the fake clock, or fails when the request's signal ends first. */
		const slow = (ms: number, body: () => Response) => (_: unknown, init?: RequestInit) =>
			new Promise<Response>((ok, no) => {
				setTimeout(() => ok(body()), ms);
				init?.signal?.addEventListener('abort', () => no(new Error('aborted')));
			});
		const bot = () =>
			osaFetch('/api/mapping-bot', {
				method: 'POST',
				body: JSON.stringify({ instruction: 'x', network: 'mainnet' })
			});
		const gql = () =>
			osaFetch('/api/gql?service=vsc', {
				method: 'POST',
				headers: { 'x-gql-upstream': 'https://api.okinoko.io' },
				body: '{}'
			});

		// AbortSignal.timeout runs on the real clock; here it follows the fake one.
		const timeout = AbortSignal.timeout;
		beforeEach(() => {
			vi.useFakeTimers();
			AbortSignal.timeout = (ms: number) => {
				const c = new AbortController();
				setTimeout(() => c.abort(new Error('timeout')), ms);
				return c.signal;
			};
		});
		afterEach(() => {
			AbortSignal.timeout = timeout;
			vi.useRealTimers();
		});

		it.each([
			['the mapping bot', bot, 'address mapping exists: bc1qexampleaddress'],
			['a Magi node', gql, '{"data":{}}']
		])('%s: 45 s is answered, 61 s is a 502', async (_n, ask, text) => {
			for (const [ms, status] of [
				[45_000, 200],
				[61_000, 502]
			]) {
				globalThis.fetch = vi.fn(slow(ms, () => new Response(text))) as typeof fetch;
				const res = ask();
				await vi.advanceTimersByTimeAsync(62_000);
				expect((await res).status).toBe(status);
			}
		});

		/** Prices with a ticker per Hive node: [seconds until the answer, latest]. */
		async function prices(tickers: [number, string][], coingeckoMs = 100) {
			vi.setSystemTime(Date.now() + 7_200_000 + (priceRun += 3_600_000)); // past any cached price
			const nodes = nodesFor('hive', 'vsc-mainnet');
			globalThis.fetch = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
				const i = nodes.indexOf(String(url));
				if (i < 0)
					return slow(coingeckoMs, () => new Response('{"bitcoin":{"usd":95000},"hive":{"usd":0.3}}'))(url, init);
				const [s, latest] = tickers[i % tickers.length];
				return slow(s * 1000, () => new Response(JSON.stringify({ result: { latest } })))(url, init);
			}) as typeof fetch;
			const t0 = Date.now();
			let at = 0;
			const res = osaFetch('/api/cryptoprices').then((r) => ((at = Date.now() - t0), r));
			await vi.advanceTimersByTimeAsync(62_000);
			const r = await res;
			return { status: r.status, at, rate: r.ok ? 0.3 / (await r.json()).hive_dollar.usd : 0 };
		}
		let priceRun = 0;

		it('prices: two nodes that agree settle it, a hung one holds nobody up', async () => {
			const p = await prices([[1, '0.350'], [2, '0.351'], [59, '0.350'], [59, '0.350']]);
			expect(p.status).toBe(200);
			expect(p.at).toBeLessThan(3_000);
			expect(p.rate).toBeCloseTo(0.35, 2);
		});

		it('prices: the first node to answer cannot set them alone', async () => {
			const p = await prices([[1, '0.010'], [6, '0.350'], [7, '0.351'], [8, '0.350']]);
			expect(p.rate).toBeCloseTo(0.35, 2);
		});

		it('prices: 15 s per node and 20 s for the USD price are still prices', async () => {
			const p = await prices([[15, '0.350']], 20_000);
			expect(p.status).toBe(200);
		});

		it('prices: no two agree, the middle one of all; one answer alone is none', async () => {
			expect((await prices([[1, '0.1'], [2, '0.2'], [3, '0.3'], [4, '0.4']])).rate).toBeCloseTo(0.2, 6);
			expect((await prices([[1, '0.35'], [70, '0.35'], [70, '0.35'], [70, '0.35'], [70, '0.35'], [70, '0.35']])).status).toBe(502);
		});
	});
});
