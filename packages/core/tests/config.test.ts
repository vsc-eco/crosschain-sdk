import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAINNET_CONFIG, TESTNET_CONFIG } from '../src/index.js';

/**
 * MAINNET_CONFIG / TESTNET_CONFIG are written out by hand for the 0.0.x API.
 * The SDK does not read their contracts or nodes (OsaSwap's own code picks
 * them), but integrators may, so they must name what OsaSwap uses. These read
 * OsaSwap's copied files as text: those files import SvelteKit modules core
 * cannot load. A sync that changes an ID fails here until the config follows.
 */
const osa = (path: string) =>
	readFileSync(new URL(`../../widget/osaswap/src/${path}`, import.meta.url), 'utf8');

function one(src: string, re: RegExp, what: string): string {
	const m = src.match(re);
	if (!m) throw new Error(`${what} not found in OsaSwap's source: the sync changed it, recheck`);
	return m[1];
}

describe('configs name what OsaSwap uses', () => {
	const routers = osa('lib/dexRouterIds.ts');
	const constants = osa('lib/constants.ts');
	const env = osa('lib/nodeSelection/env.ts');

	it('DEX router', () => {
		expect(MAINNET_CONFIG.dexRouterContractId).toBe(
			one(routers, /'vsc-mainnet':\s*'(vsc1\w+)'/, 'mainnet router')
		);
		expect(TESTNET_CONFIG.dexRouterContractId).toBe(
			one(routers, /'vsc-testnet':\s*'(vsc1\w+)'/, 'testnet router')
		);
	});

	it('BTC mapping contract', () => {
		const m = constants.match(
			/BTC_MAPPING_CONTRACT_ID = isVscTestnet\(\)\s*\?\s*'(vsc1\w+)'\s*:\s*'(vsc1\w+)'/
		);
		expect(m).not.toBeNull();
		expect(TESTNET_CONFIG.btcMappingContractId).toBe(m![1]);
		expect(MAINNET_CONFIG.btcMappingContractId).toBe(m![2]);
	});

	it('gateway account', () => {
		const gw = one(constants, /export const vscGateway = '([\w.-]+)'/, 'vscGateway');
		expect(MAINNET_CONFIG.gatewayAccount).toBe(gw);
		expect(TESTNET_CONFIG.gatewayAccount).toBe(gw);
	});

	it('Magi API nodes, in OsaSwap order', () => {
		const list = (name: string) =>
			[...one(env, new RegExp(`export const ${name} = \\[([^\\]]*)\\]`), name).matchAll(/'([^']+)'/g)].map(
				(m) => m[1]
			);
		expect(MAINNET_CONFIG.gqlUrls).toEqual(list('FALLBACK_VSC_API_NODES'));
		expect(TESTNET_CONFIG.gqlUrls).toEqual(list('FALLBACK_VSC_API_NODES_TESTNET'));
		expect(MAINNET_CONFIG.gqlUrl).toBe(list('FALLBACK_VSC_API_NODES')[0]);
		expect(TESTNET_CONFIG.gqlUrl).toBe(list('FALLBACK_VSC_API_NODES_TESTNET')[0]);
	});

	it('mapping bot = the widget shim that stands in for OsaSwap’s /api/mapping-bot route', () => {
		const shim = readFileSync(new URL('../../widget/shims/fetch.ts', import.meta.url), 'utf8');
		expect(MAINNET_CONFIG.mappingBotUrl).toBe(one(shim, /mainnet: '(https:[^']+)'/, 'mainnet bot'));
		expect(TESTNET_CONFIG.mappingBotUrl).toBe(one(shim, /testnet: '(https:[^']+)'/, 'testnet bot'));
	});
});
