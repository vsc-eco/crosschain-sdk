/**
 * Builds OsaSwap's swap (osaswap/, a byte-for-byte copy) into one custom
 * element, <osaswap-swap>, that runs on any site.
 *
 * Everything that differs from osaswap.com is in this file or in shims/:
 *  - aliases: SvelteKit's `$app/*`, `$env/*` and Houdini's `$houdini` resolve
 *    to shims/ (there is no SvelteKit and no OsaSwap server in an embed);
 *  - PATCHES (shims/patches.ts): the few in-file edits, each matched exactly
 *    once or the build stops;
 *  - `fetch` and `localStorage` inside osaswap/ only: OsaSwap's server routes
 *    answered in the browser (shims/fetch.ts), storage namespaced to the
 *    widget (shims/storage.ts). The host page's globals are never touched;
 *  - static images named by absolute path ('/btc/btc.svg') become bundled
 *    assets, so they load from the widget, not the host site;
 *  - WalletConnect's Node-only `require("ws")` fallback is removed, so a
 *    bundler that reads the widget does not look for `ws` (noNodeWebSocket);
 *  - Vite's preload helper names in the output are renamed, so an app that
 *    bundles the widget with Vite can build (ownPreloadNames);
 *  - CSS: every selector scoped under .osaswap-widget (OsaSwap's :root/html/
 *    body rules land on the widget's own root), rem turned to px at 16px so
 *    the card keeps its size whatever the host page's root font size.
 */
import { defineConfig, type Plugin } from 'vite';
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import inject from '@rollup/plugin-inject';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';
import type { AcceptedPlugin, Rule } from 'postcss';
import { PATCHES } from './shims/patches';

const here = dirname(fileURLToPath(import.meta.url));
const OSA = join(here, 'osaswap');
const OSA_SRC = join(OSA, 'src');
const STATIC = join(OSA, 'static');
const SHIMS = join(here, 'shims');
const ROOT_CLASS = 'osaswap-widget';

const inOsa = (id: string) => id.startsWith(OSA + sep) || id.startsWith(OSA + '/');
const cleanId = (id: string) => id.split('?')[0];

/** shims/patches.ts, applied to the copied files. Fails the build when an
 *  anchor is gone or ambiguous, so a re-sync can never silently drop one. */
function osaPatches(): Plugin {
	const byFile = new Map<string, typeof PATCHES>();
	for (const p of PATCHES) {
		const abs = join(OSA, p.file);
		if (!existsSync(abs)) throw new Error(`patch target missing: ${p.file}`);
		byFile.set(abs, [...(byFile.get(abs) ?? []), p]);
	}
	return {
		name: 'osaswap-patches',
		enforce: 'pre',
		load(id) {
			const file = cleanId(id);
			const patches = byFile.get(file);
			if (!patches || id.includes('?')) return null;
			let code = readFileSync(file, 'utf8');
			for (const p of patches) {
				const n = code.split(p.find).length - 1;
				if (n !== 1) throw new Error(`patch for ${p.file} matched ${n} times (needs 1): ${p.why}`);
				code = code.replace(p.find, () => p.replace);
			}
			return code;
		},
		// OsaSwap's own fee account left in a copied file (a re-sync added one
		// no patch replaces): the build stops, so no release charges OsaSwap's
		// fee in place of the integrator's. OsaSwap's own tests (run on the copy,
		// never bundled) name the account to check it.
		transform(code, id) {
			const file = cleanId(id);
			if (!inOsa(file) || id.includes('?') || /\.(test|spec)\.[cm]?[jt]s$/.test(file)) return null;
			if (/['"`]hive:altera\.app['"`]/.test(code))
				this.error(`${relative(OSA, file)}: OsaSwap's fee account outside shims/patches.ts; add a patch for it`);
			return null;
		}
	};
}

/** '@zag-js/svelte' inside the copied code -> the shim whose `portal` keeps
 *  dialogs inside the widget's scope (the shim itself still gets the real one). */
function zagPortal(): Plugin {
	const shim = join(SHIMS, 'zag-svelte.ts');
	return {
		name: 'osaswap-zag-portal',
		enforce: 'pre',
		async resolveId(source, importer) {
			if (source !== '@zag-js/svelte' || !importer || cleanId(importer) === shim) return null;
			return shim;
		}
	};
}

/** '/btc/btc.svg' in the copied code -> a bundled asset URL. */
function staticImages(): Plugin {
	const files = new Map<string, string>(); // '/btc/btc.svg' -> abs path
	const walk = (dir: string) => {
		for (const name of readdirSync(dir, { withFileTypes: true })) {
			const abs = join(dir, name.name);
			if (name.isDirectory()) {
				if (name.name !== 'fonts') walk(abs);
			} else files.set('/' + relative(STATIC, abs).split(sep).join('/'), abs);
		}
	};
	walk(STATIC);
	const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return {
		name: 'osaswap-static-images',
		enforce: 'pre',
		transform(code, id) {
			const file = cleanId(id);
			if (!inOsa(file) || id.includes('?') || !/\.(svelte|ts|js)$/.test(file)) return null;
			const used = [...files.keys()].filter((u) => code.includes(`'${u}'`) || code.includes(`"${u}"`));
			if (!used.length) return null;
			const imports: string[] = [];
			let out = code;
			used.forEach((u, i) => {
				const v = `__osaImg${i}`;
				imports.push(`import ${v} from ${JSON.stringify(files.get(u) + '?url')};`);
				if (file.endsWith('.svelte')) {
					// markup attribute src="/x.svg" -> src={v}; inside <script>, a string literal -> v
					out = out.replace(new RegExp(`(\\s[a-zA-Z:-]+)="${esc(u)}"`, 'g'), `$1={${v}}`);
				}
				out = out.replace(new RegExp(`(['"])${esc(u)}\\1`, 'g'), v);
			});
			if (file.endsWith('.svelte')) {
				const m = out.match(/<script(?![^>]*context=)(?![^>]*module)[^>]*>/);
				if (!m) return `<script lang="ts">${imports.join('')}</script>\n${out}`;
				return out.replace(m[0], `${m[0]}\n${imports.join('\n')}`);
			}
			return `${imports.join('\n')}\n${out}`;
		}
	};
}

/** url(/fonts/x) etc. in the CSS name OsaSwap's static folder (its site
 *  root). Vite leaves such urls as they are; this copies each named file into
 *  dist/ under the same path and points the url there, next to the CSS. */
function staticCssUrls(): Plugin {
	return {
		name: 'osaswap-static-css-urls',
		enforce: 'post',
		generateBundle(_o, bundle) {
			const emitted = new Set<string>();
			for (const a of Object.values(bundle)) {
				if (a.type !== 'asset' || !a.fileName.endsWith('.css')) continue;
				const css = String(a.source);
				a.source = css.replace(/url\((['"]?)\/([^'")]+)\1\)/g, (m, q, path) => {
					const abs = join(STATIC, path);
					if (!existsSync(abs)) return m;
					if (!emitted.has(path)) {
						this.emitFile({ type: 'asset', fileName: path, source: readFileSync(abs) });
						emitted.add(path);
					}
					return `url(${q}./${path}${q})`;
				});
			}
		}
	};
}

/** PostCSS: scope every selector under .osaswap-widget; :root / html / body
 *  become the widget root itself. */
function scopeToWidget(): AcceptedPlugin {
	const root = `.${ROOT_CLASS}`;
	const LEAD = /^(:root|html|body)(?=$|[\s.#[:>+~])/;
	// OsaSwap's theme classes live on <html> (src/lib/theme.ts), so a component's
	// `:global(.light-theme) x` means "light-theme anywhere above". In the widget
	// they sit on the root itself (.osaswap-widget.light-theme, on the embed and
	// on the dialog layer) or, for .alt-light, on .alt-root inside it: both forms.
	const THEME_LEAD = /^\.(light-theme|dark-theme|alt-light|alt-flat)(?=$|[\s.#[:>+~])/;
	const scopeAll = (sel: string): string[] =>
		THEME_LEAD.test(sel.trim()) ? [`${root}${sel.trim()}`, scopeOne(sel)] : [scopeOne(sel)];
	const scopeOne = (sel: string): string => {
		const s = sel.trim();
		if (!s) return s;
		if (s.startsWith(root)) return s;
		if (/^(from|to|\d+%)$/.test(s)) return s; // keyframe steps
		if (LEAD.test(s)) {
			// ':root.dark-theme x' -> '.osaswap-widget.dark-theme x'; also 'html body x'
			let rest = s.replace(LEAD, '');
			while (/^\s+(html|body)(?=$|[\s.#[:>+~])/.test(rest)) rest = rest.replace(/^\s+(html|body)/, '');
			return `${root}${rest}`;
		}
		return `${root} ${s}`;
	};
	return {
		postcssPlugin: 'osaswap-scope',
		Rule(rule: Rule) {
			let p = rule.parent;
			while (p && p.type !== 'root') {
				if (p.type === 'atrule' && /keyframes$/i.test((p as { name: string }).name)) return;
				p = p.parent as typeof p;
			}
			if ((rule as { __osaScoped?: boolean }).__osaScoped) return;
			rule.selectors = rule.selectors.flatMap(scopeAll);
			(rule as { __osaScoped?: boolean }).__osaScoped = true;
		}
	};
}

/** Svelte style preprocessor: lang="scss" through Sass, nothing else (no
 *  component style imports anything, checked 22.12). */
function scssOnly() {
	return {
		name: 'osaswap-scss',
		async style({ content, attributes, filename }: { content: string; attributes: Record<string, string | boolean>; filename?: string }) {
			let css = content;
			if (attributes.lang === 'scss') {
				const sass = await import('sass');
				css = sass.compileString(content, { syntax: 'scss', style: 'expanded' }).css;
			}
			return { code: css };
		}
	};
}

/** PostCSS: rem -> px at OsaSwap's root size (the browser's 16px; OsaSwap
 *  never sets html font-size), so a host page's root size cannot resize it. */
function remToPx(): AcceptedPlugin {
	const RE = /(-?\d*\.?\d+)rem\b/g;
	const px = (_m: string, n: string) => `${+(Number(n) * 16).toFixed(4)}px`;
	return {
		postcssPlugin: 'osaswap-rem',
		Declaration(decl) {
			if (decl.value.includes('rem')) decl.value = decl.value.replace(RE, px);
		},
		AtRule(at) {
			// @media (max-width: 36rem): media queries count rem from the
			// browser's default, never the page's, but convert for one rule.
			if (at.params.includes('rem')) at.params = at.params.replace(RE, px);
		}
	};
}

/**
 * WalletConnect's socket (@walletconnect/jsonrpc-ws-connection) falls back to
 * `require("ws")` where there is no WebSocket at all. A browser always has one,
 * so that branch never runs, but a bundler that reads the widget (Vite, webpack:
 * the React path) still tries to resolve `ws` and fails. The widget runs in
 * browsers only, so the fallback becomes "no WebSocket". Exactly one such
 * require is expected in the whole build; any other count stops it, so a
 * WalletConnect update that changes this is looked at, not shipped.
 */
function noNodeWebSocket(): Plugin {
	const FIND = 'require("ws")';
	let count = 0;
	return {
		name: 'osaswap-no-node-ws',
		buildStart() {
			count = 0;
		},
		renderChunk(code) {
			const n = code.split(FIND).length - 1;
			if (!n) return null;
			count += n;
			return { code: code.split(FIND).join('void 0'), map: null };
		},
		generateBundle() {
			if (count !== 1) this.error(`expected one require("ws") (WalletConnect's Node fallback), found ${count}: recheck it`);
		}
	};
}

/**
 * Vite's own preload helper keeps its names in our output (`__vitePreload`
 * imported between chunks, `const __vite__mapDeps`). An app that bundles the
 * widget with Vite (the React entry imports these chunks) has Vite add the same
 * names again, and its production build stops: "Identifier '__vitePreload' has
 * already been declared" (found building a partner site, 23.12). Renamed here
 * to names of the same length, so the source maps still line up.
 */
function ownPreloadNames(): Plugin {
	const NAMES: [string, string][] = [
		['__vitePreload', '__osaxPreload'],
		['__vite__mapDeps', '__osa___mapDeps']
	];
	return {
		name: 'osaswap-own-preload-names',
		enforce: 'post',
		generateBundle: {
			order: 'post',
			handler(_options, bundle) {
				let renamed = 0;
				for (const chunk of Object.values(bundle)) {
					if (chunk.type !== 'chunk') continue;
					for (const [from, to] of NAMES) {
						const n = chunk.code.split(from).length - 1;
						if (!n) continue;
						renamed += n;
						chunk.code = chunk.code.split(from).join(to);
					}
					for (const [from] of NAMES)
						if (chunk.code.includes(from)) this.error(`${from} left in ${chunk.fileName}`);
				}
				if (!renamed) this.error('found no Vite preload helper to rename: recheck ownPreloadNames');
			}
		}
	};
}

export default defineConfig({
	base: './',
	publicDir: false,
	plugins: [
		noNodeWebSocket(),
		ownPreloadNames(),
		osaPatches(),
		zagPortal(),
		staticImages(),
		staticCssUrls(),
		svelte({
			configFile: false,
			// Component <style> blocks: SCSS compiled here, nothing else. The
			// scoping and rem passes must see Svelte's COMPILED CSS (after its
			// own hashing), so they run in the main css pipeline below.
			// (vitePreprocess's style step cannot be used: the plugin hands it
			// the main config, scoping included, whatever is passed in.)
			preprocess: [vitePreprocess({ style: false }), scssOnly()],
			compilerOptions: { runes: true }
		}),
		// The wallet libraries keep their sessions in localStorage: Aioha (the
		// Hive login, HiveAuth and HiveSigner tokens), AppKit (@appkit/*), wagmi
		// (wagmi.store, wagmi.recentConnectorId), the Coinbase and Base SDKs. On
		// a host site that runs any of them itself that would be ONE session for
		// both: the widget would come up logged in as the site's user, and a
		// logout in either would log out the other. Every bundled library gets
		// the widget's namespaced storage instead, as OsaSwap's own code does.
		// (Only files that name localStorage are parsed. WalletConnect's
		// pairings live in IndexedDB, which this does not reach.)
		{
			...inject({
				include: [/node_modules[\\/].*\.[cm]?js(\?.*)?$/],
				modules: {
					localStorage: [join(SHIMS, 'storage.ts'), 'osaLocalStorage'],
					'window.localStorage': [join(SHIMS, 'storage.ts'), 'osaLocalStorage']
				}
			}),
			name: 'osaswap-library-storage',
			enforce: 'post'
		} as Plugin,
		{
			...inject({
				include: [/osaswap[\\/]src[\\/].*\.(ts|js|svelte)(\?.*)?$/],
				exclude: [/type=style/, /\.(css|scss)(\?.*)?$/],
				modules: {
					fetch: [join(SHIMS, 'fetch.ts'), 'osaFetch'],
					localStorage: [join(SHIMS, 'storage.ts'), 'osaLocalStorage'],
					'globalThis.localStorage': [join(SHIMS, 'storage.ts'), 'osaLocalStorage'],
					'window.localStorage': [join(SHIMS, 'storage.ts'), 'osaLocalStorage']
				}
			}),
			enforce: 'post'
		} as Plugin
	],
	resolve: {
		alias: [
			{ find: /^\$lib\//, replacement: OSA_SRC + '/lib/' },
			{ find: /^\$lib$/, replacement: OSA_SRC + '/lib' },
			{ find: /^@styles\//, replacement: OSA_SRC + '/styles/' },
			{ find: /^\$src\//, replacement: OSA_SRC + '/' },
			{ find: /^\$routes\//, replacement: OSA_SRC + '/routes/' },
			{ find: /^\$houdini$/, replacement: join(SHIMS, 'houdini.ts') },
			{ find: /^\$app\/environment$/, replacement: join(SHIMS, 'app-environment.ts') },
			{ find: /^\$app\/navigation$/, replacement: join(SHIMS, 'app-navigation.ts') },
			{ find: /^\$app\/state$/, replacement: join(SHIMS, 'app-state.ts') },
			{ find: /^\$env\/dynamic\/public$/, replacement: join(SHIMS, 'env-public.ts') },
			{ find: /^@sveltejs\/kit$/, replacement: join(SHIMS, 'sveltekit.ts') },
			{ find: /^osaswap-shims\/(.+)$/, replacement: join(SHIMS, '$1') }
		],
		conditions: ['svelte', 'browser', 'module', 'import', 'default'],
		mainFields: ['svelte', 'browser', 'module', 'jsnext:main', 'jsnext']
	},
	css: {
		postcss: { plugins: [scopeToWidget(), remToPx()] },
		preprocessorOptions: { scss: { api: 'modern-compiler' } }
	},
	build: {
		outDir: 'dist',
		emptyOutDir: true,
		target: 'es2022',
		cssCodeSplit: false,
		// No <link rel=modulepreload> for the chunks: an app that bundles the widget
		// renames them, and the preload list kept the old names (404s on every load).
		modulePreload: false,
		sourcemap: true,
		rollupOptions: {
			input: { 'osaswap-swap': join(here, 'src', 'entry.ts') },
			// The entry may also hold shared code, so it stays dist/osaswap-swap.js
			// itself (no facade): its import.meta.url must be the dist folder.
			preserveEntrySignatures: 'allow-extension',
			output: {
				format: 'es',
				entryFileNames: '[name].js',
				chunkFileNames: 'chunks/[name]-[hash].js',
				assetFileNames: (a) =>
					(a.names?.[0] ?? a.name ?? '').endsWith('.css')
						? 'osaswap-swap.css'
						: 'assets/[name]-[hash][extname]'
			}
		}
	}
});
