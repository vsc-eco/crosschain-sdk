import { defineConfig, mergeConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import viteConfig from './vite.config';

/**
 * OsaSwap's own unit tests, unchanged, run against the copy in osaswap/ with
 * the widget's shims and patches in place: what they test is the code the
 * widget (and the headless SDK) ship. scripts/osaswap-tests.mjs runs this and
 * compares the failures with tests/osaswap/known-differences.json.
 *
 * As OsaSwap runs them: its "server" project (environment node), so not the
 * `*.svelte.test.ts` component suites, which the sync does not copy.
 */
const UI_ONLY = new Set(['osaswap-static-images', 'osaswap-static-css-urls']);

export default mergeConfig(
	{ ...viteConfig, plugins: (viteConfig.plugins as Plugin[]).filter((p) => p && !UI_ONLY.has(p.name)) },
	defineConfig({
		test: {
			environment: 'node',
			include: ['osaswap/src/**/*.test.ts'],
			setupFiles: ['./tests/osaswap/setup.ts'],
			testTimeout: 20_000
		}
	})
);
