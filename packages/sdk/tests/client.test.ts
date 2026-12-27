import { describe, expect, it, vi } from 'vitest';
import { createMagi, MAINNET_CONFIG, TESTNET_CONFIG } from '../dist/index.js';

/**
 * What createMagi decides before any of OsaSwap's code loads: none of these
 * reach the network, and the test fails if one tries.
 */
vi.stubGlobal('fetch', () => {
	throw new Error('this test must not reach the network');
});

describe('fee', () => {
	it('is optional', () => {
		expect(createMagi().config.referral).toBeNull();
		expect(createMagi({ fee: null }).config.referral).toBeNull();
	});

	it('takes a Hive name, @name or hive:name, and names it hive:name', () => {
		for (const account of ['altera.app', '@altera.app', 'hive:altera.app', ' Altera.App '])
			expect(createMagi({ fee: { account, bps: 25 } }).config.referral).toEqual({
				beneficiary: 'hive:altera.app',
				bps: 25
			});
	});

	it('refuses what is not a Hive account name', () => {
		for (const account of ['', 'a', 'has space', 'UPPER_', '0x1111111111111111111111111111111111111111', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'])
			expect(() => createMagi({ fee: { account, bps: 25 } })).toThrow();
	});

	it('bps is a whole number from 1 to 1000 (the router cap)', () => {
		expect(createMagi({ fee: { account: 'altera.app', bps: 1 } }).config.referral?.bps).toBe(1);
		expect(createMagi({ fee: { account: 'altera.app', bps: 1000 } }).config.referral?.bps).toBe(1000);
		for (const bps of [0, -1, 1001, 2.5, Number.NaN, Infinity])
			expect(() => createMagi({ fee: { account: 'altera.app', bps } })).toThrow(/1 to 1000/);
	});
});

describe('0.0.x config', () => {
	it('config.referral becomes the fee', () => {
		const m = createMagi({
			config: { ...MAINNET_CONFIG, referral: { beneficiary: '@altera.app', bps: 30, usdThreshold: 5 } }
		});
		expect(m.config.referral).toEqual({ beneficiary: 'hive:altera.app', bps: 30 });
	});

	it('fee wins over config.referral, null included', () => {
		const config = { ...MAINNET_CONFIG, referral: { beneficiary: 'altera.app', bps: 30 } };
		expect(createMagi({ config, fee: { account: 'tibfox', bps: 10 } }).config.referral).toEqual({
			beneficiary: 'hive:tibfox',
			bps: 10
		});
		expect(createMagi({ config, fee: null }).config.referral).toBeNull();
	});

	it('config.network picks the network; a disagreeing network is refused', () => {
		expect(createMagi({ config: TESTNET_CONFIG }).config.dexRouterContractId).toBe(
			TESTNET_CONFIG.dexRouterContractId
		);
		expect(createMagi({ network: 'testnet' }).config.network).toBe('vsc-testnet');
		expect(createMagi().config.network).toBe('vsc-mainnet');
		expect(() => createMagi({ network: 'mainnet', config: TESTNET_CONFIG })).toThrow(/disagree/);
	});

	it('an unknown network is refused, never read as mainnet', () => {
		for (const network of ['Testnet', 'TESTNET', 'test', 'vsc-testnet', '', 'main'])
			expect(() => createMagi({ network: network as never })).toThrow(/'mainnet' or 'testnet'/);
		for (const network of ['testnet', 'mainnet', 'vsc-Testnet'])
			expect(() => createMagi({ config: { ...TESTNET_CONFIG, network: network as never } })).toThrow(
				/'vsc-mainnet' or 'vsc-testnet'/
			);
	});

	it('the config values are not read from what the integrator passes (OsaSwap picks)', () => {
		const m = createMagi({ config: { ...MAINNET_CONFIG, dexRouterContractId: 'vsc1Fake', gqlUrl: 'https://evil.example' } });
		expect(m.config.dexRouterContractId).toBe(MAINNET_CONFIG.dexRouterContractId);
		expect(m.config.gqlUrl).toBe(MAINNET_CONFIG.gqlUrl);
	});
});

describe('refused before anything loads', () => {
	const req = {
		username: 'lordbutterfly',
		from: { asset: 'hive', network: 'hive' as const },
		to: { asset: 'hbd', network: 'hive' as const },
		amount: '1'
	};

	it('swap() and quickSwap() need aioha', async () => {
		const m = createMagi();
		await expect(m.swap(req)).rejects.toThrow(/without `aioha`/);
		await expect(m.quickSwap({} as never)).rejects.toThrow(/without `aioha`/);
	});

	it('getBtcDepositAddress needs an amount', async () => {
		await expect(
			createMagi().getBtcDepositAddress({ recipient: 'x', assetOut: 'HIVE', destinationChain: 'HIVE' } as never)
		).rejects.toThrow(/needs `amount`/);
	});

	it('getBtcDepositAddress pays out only on HIVE, MAGI or ETH (0.0.x also took BTC)', async () => {
		for (const destinationChain of ['BTC', 'hive', 'magi', '', undefined, 'toString'])
			await expect(
				createMagi().getBtcDepositAddress({
					recipient: 'lordbutterfly',
					assetOut: 'HIVE',
					destinationChain,
					amount: '0.001'
				} as never)
			).rejects.toThrow(/destinationChain must be 'HIVE', 'MAGI' or 'ETH'/);
	});

	it('getBalance is HIVE and HBD only, and needs a name', async () => {
		const m = createMagi();
		expect(await m.getBalance('lordbutterfly', 'BTC')).toBeNull();
		expect(await m.getBalance('lordbutterfly', 'ETH')).toBeNull();
		expect(await m.getBalance('', 'HIVE')).toBeNull();
	});
});

describe('a failed signer', async () => {
	const { signerFailed, SwapRefused } = await import('../src/errors');
	it('the user refused (4001): nothing was broadcast, a SwapRefused', () => {
		const e = signerFailed(Object.assign(new Error('User rejected'), { code: 4001 }));
		expect(e).toBeInstanceOf(SwapRefused);
		expect(e.message).toBe('User rejected');
	});
	it('anything else may have broadcast first: a plain Error that says so', () => {
		for (const cause of [new Error('timeout'), Object.assign(new Error('500'), { code: 5000 }), 'down']) {
			const e = signerFailed(cause);
			expect(e).not.toBeInstanceOf(SwapRefused);
			expect(e.message).toMatch(/may already be on chain/);
		}
	});
});
