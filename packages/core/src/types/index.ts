/**
 * Assets and network settings of the 0.0.x API, kept so existing code still
 * compiles. The SDK (0.1) reads only `network` and `referral` from a
 * `MagiConfig`: nodes and contracts are picked the way OsaSwap picks them
 * (see @vsc.eco/crosschain-sdk), so the values below are what OsaSwap uses
 * today, for reference.
 */

/** The assets `CoinAmount` knows. New Magi tokens are plain strings in the
 *  SDK's `assets()`, not members of this union. */
export type SwapAsset = 'HIVE' | 'HBD' | 'BTC' | 'ETH' | 'USDC';

/** Where a swap's output is paid out, as the DEX router names it. */
export type DestinationChain = 'HIVE' | 'BTC' | 'ETH';

export interface MagiConfig {
	network: 'vsc-mainnet' | 'vsc-testnet';
	dexRouterContractId: string;
	btcMappingContractId: string;
	gatewayAccount: string;
	/** Not read by the SDK since 0.1 (OsaSwap's node pick decides). */
	gqlUrl?: string;
	/** Not read by the SDK since 0.1 (OsaSwap's node pick decides). */
	gqlUrls?: string[];
	/** Not read by the SDK since 0.1 (OsaSwap's node pick decides). */
	indexerUrl?: string;
	hiveAssetName?: string;
	hbdAssetName?: string;
	/** The integrator's fee. Since 0.1 it is charged on EVERY swap (the
	 *  router takes it once, at the HBD point); `usdThreshold` is not read. */
	referral?: ReferralConfig | null;
	/** Not read by the SDK since 0.1 (OsaSwap's mapping-bot address is used). */
	mappingBotUrl?: string;
}

export interface ReferralConfig {
	/** The Hive account that receives the fee (`name`, `@name` or `hive:name`). */
	beneficiary: string;
	/** Basis points, 1-1000 (the router's cap). */
	bps: number;
	/** 0.0.x only. Not read since 0.1: the fee applies to every swap. */
	usdThreshold?: number;
}

/** Mainnet, as OsaSwap runs it (its dexRouterIds.ts, constants.ts,
 *  nodeSelection/env.ts). */
export const MAINNET_CONFIG: MagiConfig = {
	network: 'vsc-mainnet',
	dexRouterContractId: 'vsc1Brvi4YZHLkocYNAFd7Gf1JpsPjzNnv4i45',
	btcMappingContractId: 'vsc1BdrQ6EtbQ64rq2PkPd21x4MaLnVRcJj85d',
	gatewayAccount: 'vsc.gateway',
	gqlUrl: 'https://api.okinoko.io',
	gqlUrls: ['https://api.okinoko.io', 'https://vsc.techcoderx.com', 'https://magi.milohpr.com'],
	indexerUrl: 'https://api.okinoko.io/hasura',
	hiveAssetName: 'HIVE',
	hbdAssetName: 'HBD',
	referral: null,
	mappingBotUrl: 'https://btc.magi.milohpr.com'
};

/** Testnet, as OsaSwap runs it. */
export const TESTNET_CONFIG: MagiConfig = {
	network: 'vsc-testnet',
	dexRouterContractId: 'vsc1Bens5nrhnbbHEUftCWaLPYegDx9LGLXEUP',
	btcMappingContractId: 'vsc1BkWohDf5fPcwn7V9B9ar6TyiWc3A2ZGJ4t',
	gatewayAccount: 'vsc.gateway',
	gqlUrl: 'https://magi-test.techcoderx.com',
	gqlUrls: [
		'https://magi-test.techcoderx.com',
		'https://api-testnet.okinoko.io',
		'https://testnet.magi.milohpr.com'
	],
	indexerUrl: 'https://api-testnet.okinoko.io/hasura',
	hiveAssetName: 'TESTS',
	hbdAssetName: 'TBD',
	referral: null,
	mappingBotUrl: 'https://btc.testnet.magi.milohpr.com'
};

/** Decimal places per asset (smallest units: milli-HIVE/HBD, sats, wei, USDC's 6). */
export const ASSET_DECIMALS: Record<SwapAsset, number> = {
	HIVE: 3,
	HBD: 3,
	BTC: 8,
	ETH: 18,
	USDC: 6
};
