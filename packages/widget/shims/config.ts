/**
 * What an embed sets, read by the shims. OsaSwap reads the same things from
 * its own server env, its localStorage preferences and its constants; here the
 * integrator sets them on the element (or the React component) instead.
 *
 * The copied OsaSwap modules read several of these once, when they are first
 * evaluated (the DEX router id, the network). So `configure()` has to run
 * before the app chunk is imported, and the network is one per page: two
 * widgets on one page share it. The fee is read at every quote and signature,
 * so it may change later.
 */
import { hiveRegex } from '$lib/auth/validateHiveUsername';

export type WidgetNetwork = 'vsc-mainnet' | 'vsc-testnet';

export interface WidgetConfig {
	network: WidgetNetwork;
	/** The integrator's fee account, as a Magi DID (`hive:name`). null = no fee. */
	feeBeneficiary: string | null;
	/** The integrator's fee in basis points, 0-1000 (the router's cap). */
	feeBps: number;
	/** Shown on the card, Review and receipt beside the fee. */
	feeLabel: string;
	/** Reown (WalletConnect) project. Without one the widget uses OsaSwap's,
	 *  which only relays for OsaSwap's own domains: browser-extension wallets
	 *  still work, phone/QR signing does not. */
	reownProjectId: string | null;
	/** Ethereum JSON-RPC to read through instead of Reown's metered API. */
	ethRpcUrl: string | null;
	/** Where "open in OsaSwap" links and the transaction history go. */
	osaswapOrigin: string;
	/** Query parameters the swap screen reads on open (`coin`, recipient). */
	startParams: URLSearchParams;
}

export const MAX_FEE_BPS = 1000;

export const widgetConfig: WidgetConfig = {
	network: 'vsc-mainnet',
	feeBeneficiary: null,
	feeBps: 0,
	feeLabel: 'App fee',
	reownProjectId: null,
	ethRpcUrl: null,
	osaswapOrigin: 'https://osaswap.com',
	startParams: new URLSearchParams()
};

const HIVE_NAME = new RegExp(`${hiveRegex}$`);

/** A Hive account name as the router's `beneficiary` wants it. Refuses what is
 *  not a Hive name, so a typo in an attribute can never send fees to nobody.
 *  The rule is OsaSwap's own (validateHiveUsername.ts), as its receiver checks use. */
export function feeAccountDid(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const name = raw.trim().replace(/^@/, '').replace(/^hive:/, '').toLowerCase();
	return HIVE_NAME.test(name) ? `hive:${name}` : null;
}

export function feeBpsFrom(raw: unknown): number {
	const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
	if (!Number.isFinite(n) || n <= 0) return 0;
	return Math.min(Math.floor(n), MAX_FEE_BPS);
}

export function configure(next: Partial<WidgetConfig>): void {
	Object.assign(widgetConfig, next);
	if (widgetConfig.feeBps > MAX_FEE_BPS) widgetConfig.feeBps = MAX_FEE_BPS;
	if (!widgetConfig.feeBeneficiary) widgetConfig.feeBps = 0;
}

/** The fee as OsaSwap's swap code reads it: active only with an account and a bps. */
export function feeActive(): boolean {
	return !!widgetConfig.feeBeneficiary && widgetConfig.feeBps > 0;
}
