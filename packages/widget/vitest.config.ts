import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

/** The widget's own tests. OsaSwap's tests (inside osaswap/) have their own
 *  run: scripts/osaswap-tests.mjs. */
export default mergeConfig(
	viteConfig,
	defineConfig({ test: { include: ['tests/**/*.test.ts'], exclude: ['tests/osaswap/**'] } })
);
