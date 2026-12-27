/**
 * `fetch` for the copied OsaSwap code (injected into osaswap/ only, never the
 * host page's global). OsaSwap calls five of its own server routes; an embed
 * has no OsaSwap server, so each is answered here, in the browser, the same
 * way the route answers it (same checks, same statuses, same body shape):
 *
 *   /api/gql?service=     -> the node named in x-gql-upstream, allowlist-checked
 *   /api/node-probe       -> the same probes, run here
 *   /api/mapping-bot      -> the BTC mapping bot, same address parse
 *   /api/btcaddress       -> 503, exactly as osaswap.com answers today
 *   /api/cryptoprices     -> the v4v feed's shape, rebuilt from CoinGecko + Hive
 *
 * Every node these reach sends CORS headers for any origin (checked 22.12 on
 * the full mainnet and testnet lists). Any other relative URL is refused, so
 * the widget never calls the integrator's own server by accident.
 */
import { GQL_PATH, nodesFor } from '$lib/nodeSelection/env';
import { isAllowedUpstreamUrl } from '$lib/nodeSelection/allowlist';
import { probeIndexer, probeVscApi, probeHiveRpc } from '$lib/nodeSelection/probes';
import { DEX_ROUTER_BY_NETWORK } from '$lib/dexRouterIds';

/** As $lib/nodeSelection/env names them. */
type Network = 'vsc-mainnet' | 'vsc-testnet';
type Category = 'indexer' | 'vsc' | 'hive';

const realFetch: typeof fetch = (...args) => globalThis.fetch(...args);

/** One upstream request: OsaSwap's own 60 s. It only ends a hang; on a slow
 *  day a node takes 6 to 15 s (mainnet 25.12.), and that answer still counts. */
const UPSTREAM_TIMEOUT_MS = 60_000;

const MAPPING_BOT: Record<'mainnet' | 'testnet', string> = {
	mainnet: 'https://btc.magi.milohpr.com',
	testnet: 'https://btc.testnet.magi.milohpr.com'
};

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}
function fail(status: number, message: string): Response {
	return json({ message }, status);
}

/**
 * AbortSignal.any where the runtime has it (Chrome 116, Firefox 124, Safari
 * 17.4, Node 20.3 and later), the same by hand elsewhere: called inside the
 * GraphQL post's try, a missing AbortSignal.any turned every read into a 502.
 */
function anySignal(signals: AbortSignal[]): AbortSignal {
	if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
	const c = new AbortController();
	for (const s of signals) {
		if (s.aborted) {
			c.abort(s.reason);
			break;
		}
		s.addEventListener('abort', () => c.abort(s.reason), { once: true });
	}
	return c.signal;
}

async function gqlProxy(url: URL, req: Request): Promise<Response> {
	const service = url.searchParams.get('service') ?? '';
	const path = (GQL_PATH as Record<string, string>)[service];
	if (!path) return fail(400, "service must be 'vsc' or 'indexer'");
	const upstreamBase = req.headers.get('x-gql-upstream');
	if (!upstreamBase) return fail(400, 'missing x-gql-upstream header');
	if (!isAllowedUpstreamUrl(upstreamBase, false)) return fail(403, 'upstream not allowed');
	const target = upstreamBase.replace(/\/+$/, '') + path;
	let res: Response;
	try {
		res = await realFetch(target, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: await req.text(),
			redirect: 'error',
			// Bounded: the card's GraphQL store passes no signal of its own.
			signal: anySignal([req.signal, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)])
		});
	} catch {
		return fail(502, 'upstream request failed');
	}
	const text = await res.text();
	try {
		return json(JSON.parse(text), res.status);
	} catch {
		return fail(502, 'upstream returned non-JSON');
	}
}

const PROBE: Record<string, (n: string[], network: Network) => Promise<string>> = {
	indexer: (n) => probeIndexer(n),
	vsc: (n, network) => probeVscApi(n, DEX_ROUTER_BY_NETWORK[network]),
	hive: (n) => probeHiveRpc(n)
};

async function nodeProbe(url: URL): Promise<Response> {
	const category = url.searchParams.get('category') ?? '';
	const probe = PROBE[category];
	if (!probe) return fail(400, "category must be 'indexer', 'vsc', or 'hive'");
	const network: Network =
		url.searchParams.get('network') === 'vsc-testnet' ? 'vsc-testnet' : 'vsc-mainnet';
	return json({ url: await probe(nodesFor(category as Category, network), network) });
}

async function mappingBot(req: Request): Promise<Response> {
	let body: { instruction?: unknown; network?: unknown };
	try {
		body = await req.json();
	} catch {
		return fail(400, 'invalid request body');
	}
	const instruction = typeof body.instruction === 'string' ? body.instruction : '';
	if (!instruction) return fail(400, 'instruction required');
	if (body.network !== 'testnet' && body.network !== 'mainnet')
		return fail(400, "network must be 'testnet' or 'mainnet'");
	let res: Response;
	try {
		res = await realFetch(MAPPING_BOT[body.network], {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ instruction }),
			redirect: 'error',
			// Bounded: a bot that never answers must not hold the SDK's queue.
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
		});
	} catch {
		return fail(502, 'mapping bot unreachable');
	}
	const text = await res.text();
	if (!res.ok) return new Response(text || 'mapping bot error', { status: res.status });
	const match = text.match(/address mapping (?:created|exists): (\S+)/);
	if (!match) return fail(502, `unexpected mapping bot response: ${text}`);
	// More than one address in one answer: which is meant is unknown, so none.
	const all = new Set([...text.matchAll(/address mapping (?:created|exists): (\S+)/g)].map((m) => m[1]));
	if (all.size > 1) return fail(502, `the mapping bot named ${all.size} addresses: ${text}`);
	// The caller (requestBtcSwapDepositAddress) re-derives this address from
	// the instruction and the contract's key before showing it, as on the site.
	return json({ address: match[1], raw: text });
}

// ---- Prices -------------------------------------------------------------------
// v4v's feed has no CORS for other sites (it allows alterawallet.com only), so
// the widget rebuilds the fields OsaSwap reads (currency/convert.ts
// toFeedPrices) the way v4v derives them: HIVE and BTC in USD from CoinGecko,
// HIVE per HBD from Hive's internal market, HBD in USD = HIVE_USD / HIVE_HBD.
// Checked 22.12 against v4v at the same minute: HBD $0.858 both ways (CoinGecko's
// own HBD price said $0.731, so it is NOT used).
const PRICE_TTL_MS = 30_000;
let priceCache: { at: number; body: unknown } | null = null;

/** Two tickers this close (1%) are the same market a moment apart. */
const TICKER_MARGIN = 0.01;

async function hiveTicker(node: string): Promise<number> {
	const r = await realFetch(node, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ jsonrpc: '2.0', method: 'condenser_api.get_ticker', params: [], id: 1 }),
		signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
		redirect: 'error'
	});
	const latest = Number((await r.json())?.result?.latest);
	if (!(latest > 0 && Number.isFinite(latest))) throw new Error('no ticker');
	return latest;
}

/**
 * Market prices, so Hive MAINNET on either network: OsaSwap's own route reads
 * v4v's mainnet prices whatever network the page is on, and the Hive testnet's
 * internal market has no real ticker.
 * One node alone cannot set the price: the first two that agree do, so a node
 * that hangs holds nobody up. When no two agree, the middle of every answer.
 */
function hiveHbdRate(): Promise<number> {
	const nodes = nodesFor('hive', 'vsc-mainnet');
	const got: number[] = [];
	let open = nodes.length;
	return new Promise((resolve, reject) => {
		const settle = () => {
			got.sort((a, b) => a - b);
			const pair = got.findIndex((v, i) => i > 0 && v - got[i - 1] <= v * TICKER_MARGIN);
			if (pair > 0) return resolve(got[pair - 1]);
			if (open > 0) return;
			if (got.length < 2) return reject(new Error('fewer than two Hive nodes answered the ticker'));
			resolve(got[(got.length - 1) >> 1]);
		};
		if (open === 0) settle();
		for (const node of nodes) {
			hiveTicker(node)
				.then(
					(latest) => void got.push(latest),
					() => {}
				)
				.finally(() => {
					open--;
					settle();
				});
		}
	});
}

async function cryptoPrices(): Promise<Response> {
	// A clock that stepped back makes the age negative: read again, never keep.
	const age = priceCache ? Date.now() - priceCache.at : -1;
	if (priceCache && age >= 0 && age < PRICE_TTL_MS) return json(priceCache.body);
	try {
		const [cg, hiveHbd] = await Promise.all([
			realFetch(
				'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,hive&vs_currencies=usd',
				{ signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), redirect: 'error' }
			).then((r) => {
				if (!r.ok) throw new Error(`CoinGecko ${r.status}`);
				return r.json();
			}),
			hiveHbdRate()
		]);
		const btcUsd = Number(cg?.bitcoin?.usd);
		const hiveUsd = Number(cg?.hive?.usd);
		if (!(btcUsd > 0) || !(hiveUsd > 0)) return fail(502, 'price source returned no price');
		const hbdUsd = hiveUsd / hiveHbd;
		const hiveBtc = hiveUsd / btcUsd;
		const hbdBtc = hbdUsd / btcUsd;
		const body = {
			bitcoin: { btc: 1, usd: btcUsd },
			hive: { btc: hiveBtc, usd: hiveUsd },
			hive_dollar: { btc: hbdBtc, usd: hbdUsd },
			v4vapp: {
				BTC_USD: btcUsd,
				sats_USD: 1e8 / btcUsd,
				HBD_USD: hbdUsd,
				HiveMarket_HBD_USD: hbdUsd,
				Hive_USD: hiveUsd,
				Hive_HBD: hiveHbd,
				sats_Hive: hiveBtc * 1e8,
				sats_HBD: hbdBtc * 1e8,
				Hive_sats: 1 / (hiveBtc * 1e8),
				HBD_sats: 1 / (hbdBtc * 1e8),
				fetch_error: [],
				last_fetch: new Date().toISOString()
			}
		};
		priceCache = { at: Date.now(), body };
		return json(body);
	} catch {
		return fail(502, 'Failed to fetch prices');
	}
}

// ---- Dispatcher -------------------------------------------------------------------
function inputUrl(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.href;
	return input.url;
}

export async function osaFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const raw = inputUrl(input);
	// Only OsaSwap's own relative paths are ours; absolute URLs go out as they are.
	if (!raw.startsWith('/') || raw.startsWith('//')) return realFetch(input, init);
	const url = new URL(raw, 'https://osaswap.invalid');
	const req = new Request(url, input instanceof Request ? input : init);
	const merged = init ? new Request(req, init) : req;
	switch (url.pathname) {
		case '/api/gql':
			return gqlProxy(url, merged);
		case '/api/node-probe':
			return nodeProbe(url);
		case '/api/mapping-bot':
			return mappingBot(merged);
		case '/api/btcaddress':
			return json({ error: 'BTC deposit address feature unavailable' }, 503);
		case '/api/cryptoprices':
			return cryptoPrices();
		default:
			return fail(404, `no such route in the widget: ${url.pathname}`);
	}
}
