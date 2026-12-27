/**
 * `$lib/auth/reown` for the headless SDK (packages/sdk). OsaSwap's module starts
 * Reown AppKit (the wallet modal: several MB of UI and wallet SDKs). The SDK has
 * no modal and no wallet login: a Hive account signs. What OsaSwap's swap code
 * reads from this module is the wagmi config, for Ethereum reads (an ETH
 * payout's gas estimate, payoutFee.ts), so that is all this builds: the same
 * chain and the same RPC choice as OsaSwap (`projectId`, `ethReadUrl` are
 * copied from OsaSwap's src/lib/auth/reown/index.ts), with no connectors.
 */
import { createConfig, http } from '@wagmi/core';
import { mainnet, sepolia } from 'viem/chains';
import { env as publicEnv } from '$env/dynamic/public';
import { ethRpcUrlsFor } from '$lib/nodeSelection/env';
import { isVscTestnet } from '$src/client';
import { ETH_CHAIN_ID } from '$lib/constants';

const notHere = (what: string) => (): never => {
	throw new Error(`${what} is not part of the headless SDK`);
};

export const projectId =
	publicEnv.PUBLIC_REOWN_PROJECT_ID || '1ce211a471be4f55974e64d25e573141';

const ethRpcOverrides = ethRpcUrlsFor(isVscTestnet() ? 'vsc-testnet' : 'vsc-mainnet');

export function ethReadUrl(): string {
	return (
		ethRpcOverrides[0] ??
		`https://rpc.walletconnect.org/v1?chainId=eip155:${ETH_CHAIN_ID}&projectId=${projectId}`
	);
}

export const networks = isVscTestnet() ? [mainnet, sepolia] : [mainnet];

type Config = ReturnType<typeof createConfig>;
export let wagmiConfig: Config | null = null;
/** No AppKit modal in the SDK. Typed as OsaSwap's so its callers type-check. */
export let modal: import('@reown/appkit').AppKit | null = null;

export function initModal(): void {
	if (wagmiConfig) return;
	const chain = ETH_CHAIN_ID === sepolia.id ? sepolia : mainnet;
	wagmiConfig = createConfig({
		chains: [chain],
		transports: { [chain.id]: http(ethReadUrl()) }
	} as Parameters<typeof createConfig>[0]);
}

export const openModal = notHere('A wallet login');
export const openModalUntilShown = notHere('A wallet login');
export function onModalClose(): () => void {
	return () => {};
}
export async function dropWalletSessionForNetworkChange(): Promise<void> {}
export async function reownLogout(): Promise<void> {}
