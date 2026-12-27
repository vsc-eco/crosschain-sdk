/**
 * Builds the headless SDK from OsaSwap's own modules: the widget's build
 * (packages/widget/vite.config.ts: the copy of OsaSwap, its patches, its shims
 * for SvelteKit, Houdini, fetch and storage), without the card.
 *
 * Differences from the widget build, all here:
 *  - no UI: the static-image and CSS plugins are left out (no component is
 *    imported, so no image or style reaches the bundle), and so is the
 *    WalletConnect `require("ws")` removal (no WalletConnect here);
 *  - `$lib/auth/reown` and its reconnect helper are the headless shims
 *    (widget/shims/headless): no AppKit modal, no wallet login;
 *  - `$app/environment` says browser = true, so OsaSwap reads the network and
 *    node pick from the shim storage in Node too;
 *  - dhive's bundled fetch is the runtime's own where there is no
 *    XMLHttpRequest (Node), see dhiveFetchInNode;
 *  - output for Node and browsers alike: ES modules, split so the engine (and
 *    the OsaSwap modules it pulls in) is evaluated only when index.js imports
 *    it, after the network is set. dhive's browser build expects a global
 *    `self`; each chunk gets a local one (globalThis), never a global.
 */
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import widget from '../widget/vite.config';

const here = dirname(fileURLToPath(import.meta.url));
const HEADLESS = join(here, '..', 'widget', 'shims', 'headless');
/** The widget's plugins the SDK leaves out: the UI's images and CSS, the
 *  WalletConnect `require("ws")` removal (no WalletConnect in the SDK) and the
 *  preload-helper rename (the SDK build has no preload helper). The last two
 *  stop a build that has nothing for them to change. */
const WIDGET_ONLY = new Set([
	'osaswap-static-images',
	'osaswap-static-css-urls',
	'osaswap-no-node-ws',
	'osaswap-own-preload-names'
]);

/**
 * dhive's browser build (the Hive client OsaSwap uses) bundles cross-fetch's
 * browser ponyfill, which always fetches with XMLHttpRequest. Node has none, so
 * every Hive read failed and dhive retried it until its timeout (an account
 * read never finished). Where there is no XMLHttpRequest, dhive gets the
 * runtime's own fetch, through a function of its own (the global is never
 * changed); in a browser it keeps its ponyfill exactly as in OsaSwap.
 */
const DHIVE_FETCH_FIND =
	'}(__self__),delete __self__.fetch.polyfill,(exports=__self__.fetch).default=__self__.fetch,exports.fetch=__self__.fetch,';
const DHIVE_FETCH_REPLACE =
	'}(__self__),delete __self__.fetch.polyfill,' +
	'(exports=(typeof XMLHttpRequest==="undefined"&&typeof globalThis.fetch==="function"?function(){return globalThis.fetch.apply(globalThis,arguments)}:__self__.fetch)).default=exports,exports.fetch=exports,';
function dhiveFetchInNode(): Plugin {
	return {
		name: 'osaswap-sdk-dhive-fetch',
		enforce: 'pre',
		transform(code, id) {
			// The file itself, not the commonjs plugin's `?commonjs-...` wrappers.
			if (id.includes('?') || !/@hiveio[\\/]dhive[\\/]dist[\\/]dhive\.js$/.test(id)) return null;
			const n = code.split(DHIVE_FETCH_FIND).length - 1;
			if (n !== 1) throw new Error(`dhive fetch patch matched ${n} times (needs 1): dhive changed, recheck it`);
			return { code: code.replace(DHIVE_FETCH_FIND, () => DHIVE_FETCH_REPLACE), map: null };
		}
	};
}

const base = widget as UserConfig;
const baseAlias = (base.resolve?.alias ?? []) as { find: RegExp | string; replacement: string }[];

export default defineConfig({
	...base,
	plugins: [dhiveFetchInNode(), ...(base.plugins as Plugin[]).filter((p) => p && !WIDGET_ONLY.has(p.name))],
	resolve: {
		...base.resolve,
		alias: [
			{ find: /^\$lib\/auth\/reown$/, replacement: join(HEADLESS, 'reown.ts') },
			{ find: /^\$lib\/auth\/reown\/reconnect$/, replacement: join(HEADLESS, 'reconnect.ts') },
			{ find: /^\$app\/environment$/, replacement: join(HEADLESS, 'app-environment.ts') },
			...baseAlias.filter((a) => String(a.find) !== String(/^\$app\/environment$/))
		],
		// Node first when the SDK is tested in Node; the bundle itself is built
		// for browsers and Node alike (see output.intro).
		conditions: ['svelte', 'browser', 'module', 'import', 'default']
	},
	build: {
		outDir: 'dist',
		emptyOutDir: true,
		target: 'es2022',
		sourcemap: true,
		minify: false,
		lib: { entry: join(here, 'src', 'index.ts'), formats: ['es'], fileName: 'index' },
		rollupOptions: {
			external: [/^@vsc\.eco\/crosschain-core(\/.*)?$/],
			output: {
				entryFileNames: '[name].js',
				chunkFileNames: 'chunks/[name]-[hash].js',
				intro: 'const self = typeof globalThis.self !== "undefined" ? globalThis.self : globalThis;'
			}
		}
	}
} as UserConfig);
