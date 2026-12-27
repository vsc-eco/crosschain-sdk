import { defineConfig } from 'vitest/config';

/**
 * The tests run against the BUILT package (dist/), which is what integrators
 * get: OsaSwap's code is bundled with the SDK's patches there, and the source
 * does not run outside the bundle. `pnpm test` builds first. Plain config on
 * purpose, so the build's plugins do not rewrite the 2 MB bundle again.
 *
 * Live tests (mainnet nodes, nothing signed or broadcast) run with MAGI_LIVE=1.
 */
export default defineConfig({
	test: {
		environment: 'node',
		include: ['tests/**/*.test.ts'],
		testTimeout: 120_000,
		hookTimeout: 120_000
	}
});
