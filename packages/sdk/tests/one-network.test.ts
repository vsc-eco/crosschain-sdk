import { expect, it, vi } from 'vitest';
import { createMagi } from '../dist/index.js';

/**
 * OsaSwap's modules read the network once, so a process runs the SDK on one
 * network. A second network must be refused, not quietly served the first
 * one's contracts. (Own file: vitest gives each file a fresh module graph.)
 */
it('a second network in the same process is refused', async () => {
	vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
	const mainnet = createMagi({ network: 'mainnet' });
	const first = mainnet.assets().catch(() => undefined);
	await expect(createMagi({ network: 'testnet' }).assets()).rejects.toThrow(
		/already runs the SDK on vsc-mainnet/
	);
	// The same network is fine.
	expect(() => createMagi({ network: 'mainnet' })).not.toThrow();
	await first;
});
