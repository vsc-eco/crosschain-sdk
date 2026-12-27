/**
 * `$env/dynamic/public` for the widget. OsaSwap's server env holds a few
 * public values; an embed takes them from the element. Anything not listed is
 * unset, which is the normal case in OsaSwap too (the node lists fall back to
 * their built-in defaults).
 */
import { widgetConfig } from './config';

export const env: Record<string, string | undefined> = new Proxy(
	{},
	{
		get(_t, key: string) {
			if (key === 'PUBLIC_REOWN_PROJECT_ID') return widgetConfig.reownProjectId ?? undefined;
			if (key === 'PUBLIC_ETH_RPC_URL' && widgetConfig.network === 'vsc-mainnet')
				return widgetConfig.ethRpcUrl ?? undefined;
			if (key === 'PUBLIC_ETH_RPC_URL_TESTNET' && widgetConfig.network === 'vsc-testnet')
				return widgetConfig.ethRpcUrl ?? undefined;
			return undefined;
		}
	}
);
