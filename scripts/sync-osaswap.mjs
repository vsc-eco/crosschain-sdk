#!/usr/bin/env node
/**
 * Copy OsaSwap's swap screen into the widget, byte for byte, from one commit.
 *
 * The widget IS OsaSwap's swap: the same Svelte components and the same route,
 * fee, RC and refund code that run on osaswap.com. Nothing under
 * `packages/widget/osaswap/` is edited by hand. What differs between the site
 * and an embed (no SvelteKit, no same-origin GraphQL proxy, the integrator's
 * own fee) lives in `packages/widget/shims/`, so a re-sync never loses it and
 * a diff of this folder against OsaSwap at the pinned commit is empty.
 *
 * Usage:
 *   node scripts/sync-osaswap.mjs --repo <OsaSwap clone (vsc-eco/altera-app)> --ref <commit>
 *
 * What is copied: every file the entry points import, followed through
 * `$lib/...`, relative imports and dynamic imports; the global styles; the
 * fonts and the static images those files name. The commit is written to
 * `packages/widget/osaswap/OSASWAP_COMMIT`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'packages', 'widget', 'osaswap');

const args = Object.fromEntries(
	process.argv.slice(2).reduce((acc, a, i, all) => {
		if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
		return acc;
	}, [])
);
if (!args.repo || !args.ref) {
	console.error('usage: sync-osaswap.mjs --repo <OsaSwap clone (vsc-eco/altera-app)> --ref <commit>');
	process.exit(2);
}

const git = (...a) =>
	execFileSync('git', ['-C', args.repo, ...a], { maxBuffer: 256 * 1024 * 1024 });
const commit = git('rev-parse', args.ref).toString().trim();
const tracked = new Set(git('ls-tree', '-r', '--name-only', commit).toString().split('\n'));
const show = (p) => git('show', `${commit}:${p}`);
const ROOT = join(here, '..');
const WIDGET_PKG = join(ROOT, 'packages', 'widget', 'package.json');

/** The swap screen, plus the modules the headless SDK re-exports. */
const ENTRIES = [
	'src/lib/sendswap/SendSwap.svelte',
	'src/lib/magiTransactions/hive/vscOperations/swap.ts',
	'src/lib/magiTransactions/hive/vscOperations/rcSizing.ts',
	'src/lib/magiTransactions/bitcoin/swapDeposit.ts',
	'src/lib/magiTransactions/bitcoin/depositAddress.ts',
	'src/lib/magiTransactions/eth/evmSwapDeposit.ts',
	'src/lib/magiTransactions/eth/magiDeposit.ts',
	'src/lib/tokens/customTokens.ts',
	'src/lib/pools/routerRegistry.ts',
	'src/lib/pools/swapCalc.ts',
	'src/lib/calc.ts',
	'src/lib/sendswap/utils/swapFeeRows.ts',
	'src/lib/sendswap/utils/sourceNetworks.ts',
	'src/lib/sendswap/utils/recipientValidation.ts',
	'src/lib/sendswap/utils/bridgeMinimums.ts',
	'src/lib/osa/osaswap-accents.css',
	// What OsaSwap's two layouts wrap the swap route in: the auth context the
	// card reads (AuthInjector), the one Connect dialog, wallet reconnect and
	// the balance polling the authed layout starts.
	'src/lib/auth/AuthInjector.svelte',
	'src/lib/auth/ConnectModal.svelte',
	'src/lib/auth/reown/reconnect.ts',
	'src/lib/stores/currentBalance.ts',
	'src/lib/stores/txStores.ts',
	// The (authed) layout's load(), run by the widget as SvelteKit runs it:
	// it restores a Reown (EVM/BTC) session on a reload. And the root layout's
	// clean-up of old wallet keys.
	'src/routes/(authed)/+layout.ts',
	'src/lib/cleanup.ts',
	// The (authed) layout's account switcher, and what the shell's account
	// chip (mirrored in src/AccountChip.svelte) reads: the name and picture.
	'src/lib/auth/SwitchUserPanel.svelte',
	'src/lib/auth/switchUserStore.ts',
	'src/lib/getAccountName.ts',
	'src/lib/auth/hive/getProfilePicUrl.ts'
];

/**
 * The files the widget mirrors by hand, because they also draw the site's
 * shell: the two layouts (src/Widget.svelte for the root layout,
 * src/AuthedEffects.svelte and Widget.svelte's SwitchUserPanel for the
 * (authed) one) and the shell's account chip and menu (src/AccountChip.svelte,
 * from AltShell). Pinned by hash: when OsaSwap changes one, the sync stops
 * until the widget's copy has been compared with it and the hash updated here
 * (or the run is given --accept-layouts after that comparison).
 */
const MIRRORED = {
	'src/routes/+layout.svelte': 'f1a0075ea1c7faaea8e9092fb5dcbb075f1f763f64d1194e1582c48d520a1ecc',
	'src/routes/(authed)/+layout.svelte': '7fbbadfdfc5ad581fde30ed5544a484d7057cfeb829146769e1df6704a04dea4',
	'src/lib/redesign/AltShell.svelte': 'e6313f286e5c8cffed3fd6a54240169acd7e1ad706995a3ab11495561383a157'
};

/** The swap route. Copied as it is (not followed: it also renders the landing
 *  page), and the widget's screen is generated from it below. */
const SWAP_ROUTE = 'src/routes/(authed)/+page.svelte';

/** Whole folders copied as they are: global styles and fonts. */
const FOLDERS = ['src/styles/', 'static/fonts/'];

/** Imports resolved by the widget build, not copied (see shims/). */
const SHIMMED = (spec) =>
	spec.startsWith('$houdini') ||
	spec.startsWith('$app/') ||
	spec.startsWith('$env/') ||
	spec === '@sveltejs/kit';
/** Named only in a JSDoc type (houdini.config.js), never loaded. */
const TYPE_ONLY = new Set(['houdini']);

const IMPORT_RE =
	/(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]|@import\s+['"]([^'"]+)['"]|@use\s+['"]([^'"]+)['"]/g;

function resolve(spec, from) {
	if (SHIMMED(spec)) return null;
	let base;
	if (spec.startsWith('$lib/')) base = posix.join('src/lib', spec.slice(5));
	else if (spec.startsWith('@styles/')) base = posix.join('src/styles', spec.slice(8));
	else if (spec.startsWith('.')) base = posix.normalize(posix.join(posix.dirname(from), spec));
	else return null; // a package
	const scss = (p) => [p, `${posix.dirname(p)}/_${posix.basename(p)}`];
	const candidates = [
		base,
		`${base}.ts`,
		`${base}.js`,
		`${base}.svelte`,
		`${base}.svelte.ts`,
		...scss(`${base}.scss`),
		`${base}.css`,
		`${base}/index.ts`,
		`${base}/index.js`
	];
	for (const c of candidates) if (tracked.has(c)) return c;
	// A `.js` specifier that is really a `.ts` source (TS ESM style).
	if (base.endsWith('.js') && tracked.has(base.replace(/\.js$/, '.ts')))
		return base.replace(/\.js$/, '.ts');
	return `MISSING:${spec} (from ${from})`;
}

const seen = new Set();
const missing = [];
const packages = new Set();
const stack = [...ENTRIES];
while (stack.length) {
	const f = stack.pop();
	if (seen.has(f)) continue;
	if (!tracked.has(f)) {
		missing.push(f);
		continue;
	}
	seen.add(f);
	if (!/\.(svelte|ts|js|scss|css)$/.test(f)) continue;
	const src = show(f).toString();
	for (const m of src.matchAll(IMPORT_RE)) {
		const spec = m.slice(1).find(Boolean);
		// Types only, never loaded: a JSDoc `@typedef {import('...')}` line and
		// SvelteKit's generated `./$types`.
		const line = src.slice(src.lastIndexOf('\n', m.index) + 1, m.index).trimStart();
		if (line.startsWith('*') || line.startsWith('//') || spec.endsWith('/$types')) continue;
		const r = resolve(spec, f);
		if (r === null) {
			if (!SHIMMED(spec) && !spec.startsWith('.') && !spec.startsWith('$'))
				packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
			continue;
		}
		if (r.startsWith('MISSING:')) missing.push(r);
		else stack.push(r);
	}
}

for (const folder of FOLDERS) for (const f of tracked) if (f.startsWith(folder)) seen.add(f);
// The GraphQL documents: the `$houdini` shim builds its stores from them, as
// Houdini builds its own. And the Houdini config one store module imports.
for (const f of tracked) if (f.startsWith('src/') && f.endsWith('.gql')) seen.add(f);
if (tracked.has('houdini.config.js')) seen.add('houdini.config.js');
seen.add(SWAP_ROUTE);

// Static images the copied sources name by absolute path ('/hive/x.svg').
const staticFiles = [...tracked].filter((f) => f.startsWith('static/'));
for (const f of [...seen]) {
	if (!/\.(svelte|ts|js|scss|css)$/.test(f)) continue;
	const src = show(f).toString();
	for (const s of staticFiles) {
		const url = s.slice('static'.length);
		if (src.includes(`'${url}'`) || src.includes(`"${url}"`) || src.includes(`(${url})`)) seen.add(s);
	}
}

// OsaSwap's own tests for the copied modules: every `x.test.ts` whose `x.ts`
// (or `x.svelte.ts`) is in the copy, and the OsaSwap files those tests read as
// text. They run unchanged against the copy and its shims in packages/widget
// (scripts/osaswap-tests.mjs). Not built: nothing imports them. The jsdom
// suites (`*.svelte.test.ts`) are OsaSwap's component tests and stay out.
const shipped = new Set(seen);
const osaTests = [...tracked].filter(
	(t) =>
		t.startsWith('src/') &&
		t.endsWith('.test.ts') &&
		!t.endsWith('.svelte.test.ts') &&
		[t.replace(/\.test\.ts$/, '.ts'), t.replace(/\.test\.ts$/, '.svelte.ts')].some((m) =>
			shipped.has(m)
		)
);
for (const t of osaTests) {
	seen.add(t);
	for (const m of show(t).toString().matchAll(/['"`](src\/[\w./$()-]+\.(?:svelte|ts))['"`]/g))
		if (tracked.has(m[1])) seen.add(m[1]);
	// The data files a test keeps beside it.
	const data = `${posix.dirname(t)}/fixture/`;
	if (show(t).includes('./fixture/')) for (const f of tracked) if (f.startsWith(data)) seen.add(f);
}

rmSync(OUT, { recursive: true, force: true });
for (const f of [...seen].sort()) {
	const dest = normalize(join(OUT, f));
	mkdirSync(dirname(dest), { recursive: true });
	writeFileSync(dest, show(f));
}
writeFileSync(join(OUT, 'OSASWAP_COMMIT'), `${commit}\n`);

// ---- The widget's swap screen, from the swap route --------------------------
// The route draws the card's surroundings (the 470px column, the full-width
// Review button) in its own <style>. The widget takes that block and the
// `.swap-screen` markup word for word; it leaves out what is the site's, not
// the swap's (the landing sections, <svelte:head>, the ?tab= redirects).
// Any anchor not found exactly once stops the sync.
{
	const route = show(SWAP_ROUTE).toString();
	const once = (re, what) => {
		const all = [...route.matchAll(new RegExp(re.source, 'g'))];
		if (all.length !== 1) throw new Error(`swap route: ${what} found ${all.length} times`);
		return all[0][0];
	};
	let markup = once(/<div class="swap-screen">[\s\S]*?\n<\/div>\n/, 'the .swap-screen block');
	const style = once(/<style lang="scss">[\s\S]*?<\/style>/, 'the style block');
	once(/<SendSwap txType="swap" \/>/, 'the SendSwap element');
	const swapOpts = (re, what, wrap) => {
		const hits = markup.match(new RegExp(re.source, 'g')) ?? [];
		if (hits.length !== 1) throw new Error(`swap route: ${what} found ${hits.length} times`);
		markup = markup.replace(re, wrap);
	};
	// The heading and the three tags become switchable (attributes heading=,
	// tags=), shown by default as on osaswap.com.
	swapOpts(/\t<a class="eyebrow"[\s\S]*?<h1>[^<]*<\/h1>\n/, 'the eyebrow + heading', (m) => `\t{#if showHeading}\n${m}\t{/if}\n`);
	swapOpts(/\t<div class="tags">[\s\S]*?\t<\/div>\n/, 'the tags', (m) => `\t{#if showTags}\n${m}\t{/if}\n`);
	const gen = join(here, '..', 'packages', 'widget', 'generated');
	mkdirSync(gen, { recursive: true });
	writeFileSync(
		join(gen, 'SwapScreen.svelte'),
		`<!-- GENERATED by scripts/sync-osaswap.mjs from OsaSwap ${commit.slice(0, 7)}:\n` +
			`     ${SWAP_ROUTE}. Do not edit; re-run the sync. -->\n` +
			`<script lang="ts">\n` +
			`\timport SendSwap from '$lib/sendswap/SendSwap.svelte';\n` +
			`\tlet { showHeading = true, showTags = true }: { showHeading?: boolean; showTags?: boolean } = $props();\n` +
			`</script>\n\n${markup}\n${style}\n`
	);
}
writeFileSync(join(OUT, 'FILES'), [...seen].sort().join('\n') + '\n');

// ---- Layouts the widget mirrors by hand -------------------------------------
const changedLayouts = Object.entries(MIRRORED).filter(
	([f, hash]) => createHash('sha256').update(show(f)).digest('hex') !== hash
);
if (changedLayouts.length && !('accept-layouts' in args)) {
	console.error(
		`OsaSwap changed ${changedLayouts.map(([f]) => f).join(', ')} since the widget's copy was made.\n` +
			'Compare it with packages/widget/src/Widget.svelte / AuthedEffects.svelte / AccountChip.svelte, then update MIRRORED.'
	);
	process.exit(1);
}

// ---- Library versions: OsaSwap's lockfile ------------------------------------
// The widget ships the library versions osaswap.com ships, and OsaSwap's
// security overrides: each dependency OsaSwap also has is set to the exact
// version its lockfile resolves.
const lock = show('pnpm-lock.yaml').toString();
const importers = lock.split('\nimporters:\n')[1].split('\npackages:\n')[0];
const rootImporter = importers.split(/\n  (?=[^ \n])/).find((b) => b.trimStart().startsWith('.:'));
const locked = {};
for (const m of rootImporter.matchAll(
	/\n      '?([^'\n:]+)'?:\n        specifier: [^\n]+\n        version: ([^\n(]+)/g
)) {
	if (/^\d/.test(m[2])) locked[m[1]] = m[2].trim();
}
const widgetPkg = JSON.parse(readFileSync(WIDGET_PKG, 'utf8'));
const pinned = [];
for (const field of ['dependencies', 'devDependencies']) {
	for (const [name, spec] of Object.entries(widgetPkg[field] ?? {})) {
		if (locked[name] && spec !== locked[name]) {
			pinned.push(`${name} ${spec} -> ${locked[name]}`);
			widgetPkg[field][name] = locked[name];
		}
	}
}
const declared = new Set([
	...Object.keys(widgetPkg.dependencies ?? {}),
	...Object.keys(widgetPkg.devDependencies ?? {})
]);
const undeclared = [...packages].filter((p) => !declared.has(p) && !TYPE_ONLY.has(p)).sort();
writeFileSync(WIDGET_PKG, JSON.stringify(widgetPkg, null, '\t') + '\n');

// Pinning the direct dependencies is not enough: pnpm resolves everything
// under them afresh (wagmi's connectors 8.x against OsaSwap's core 3.3.1 does
// not even build). So the whole runtime tree is pinned to OsaSwap's: walk its
// lockfile from the runtime libraries the widget uses, and give every package
// in that closure OsaSwap's version: globally when OsaSwap's WHOLE lockfile
// (its build tools too) has one version of it, else per parent
// (`parent@v>child`) along the runtime edges. A global pin on a package that
// only the runtime tree has once would also land on the build tools (jsdom
// got node-fetch's whatwg-url 5 and could not load). Build tools are not
// walked: they shape no code that runs in the browser.
const BUILD_ONLY = new Set([
	'vite', '@sveltejs/vite-plugin-svelte', 'sass', 'typescript', 'vitest', 'jsdom',
	'tsup', 'postcss', '@rollup/plugin-inject', '@types/react', '@types/react-dom', '@types/node'
]);
const snapText = lock.split('\nsnapshots:\n')[1] ?? '';
const snapshots = new Map();
for (const block of snapText.split(/\n(?=  [^ \n])/)) {
	const head = block.match(/^\s*'?([^\n]+?)'?:(?: \{\})?\s*(?:\n|$)/);
	if (!head) continue;
	const deps = {};
	for (const sec of block.matchAll(/^    (?:dependencies|optionalDependencies):\n((?:^      .+\n?)+)/gm)) {
		for (const line of sec[1].split('\n')) {
			const m = line.match(/^      '?([^':]+)'?: ([^\n]+)$/);
			if (m) deps[m[1]] = m[2].trim();
		}
	}
	snapshots.set(head[1], deps);
}
const splitKey = (key) => {
	const at = key.indexOf('@', key.startsWith('@') ? 1 : 0);
	return { name: key.slice(0, at), version: key.slice(at + 1).replace(/\(.*$/, '') };
};
const rootVersions = {};
for (const m of rootImporter.matchAll(
	/\n      '?([^'\n:]+)'?:\n        specifier: [^\n]+\n        version: ([^\n]+)/g
)) {
	rootVersions[m[1]] = m[2].trim();
}
const versionsOf = new Map(); // name -> Set(version)
const edges = []; // [parentName, parentVersion, childName, childVersion]
const queue = Object.keys(locked)
	.filter((n) => declared.has(n) && !BUILD_ONLY.has(n))
	.map((n) => `${n}@${rootVersions[n]}`);
const visited = new Set();
while (queue.length) {
	const key = queue.pop();
	if (visited.has(key)) continue;
	visited.add(key);
	const { name, version } = splitKey(key);
	if (!versionsOf.has(name)) versionsOf.set(name, new Set());
	versionsOf.get(name).add(version);
	for (const [child, ver] of Object.entries(snapshots.get(key) ?? {})) {
		// An alias (`name: other@1.2.3`) or a link: not pinned, still walked.
		const aliased = !/^\d/.test(ver);
		const childKey = aliased ? ver : `${child}@${ver}`;
		if (!aliased) edges.push([name, version, child, ver.replace(/\(.*$/, '')]);
		queue.push(childKey);
	}
}
const lockVersionsOf = new Map(); // name -> Set(version), every snapshot in OsaSwap's lock
for (const key of snapshots.keys()) {
	const { name, version } = splitKey(key);
	if (!lockVersionsOf.has(name)) lockVersionsOf.set(name, new Set());
	lockVersionsOf.get(name).add(version);
}
const onlyOne = (name) => (lockVersionsOf.get(name)?.size ?? 0) === 1;
const pins = {};
for (const [name, vs] of versionsOf) {
	if (onlyOne(name) && vs.size === 1 && /^\d/.test([...vs][0])) pins[name] = [...vs][0];
}
for (const [pName, pVer, cName, cVer] of edges) {
	if (!onlyOne(cName)) pins[`${pName}@${pVer}>${cName}`] = cVer;
}
const osaPkg = JSON.parse(show('package.json').toString());
const overrides = Object.fromEntries(
	Object.entries({
		...Object.fromEntries(
			Object.entries(osaPkg.pnpm?.overrides ?? {}).filter(([k]) => !k.startsWith('@vsc.eco/'))
		),
		...pins
	}).sort(([a], [b]) => a.localeCompare(b))
);
writeFileSync(
	join(OUT, 'RUNTIME_VERSIONS.json'),
	JSON.stringify(
		Object.fromEntries([...versionsOf].map(([n, v]) => [n, [...v].sort()]).sort()),
		null,
		1
	) + '\n'
);
const rootPkgPath = join(ROOT, 'package.json');
const rootPkg = JSON.parse(readFileSync(rootPkgPath, 'utf8'));
rootPkg.pnpm = { ...(rootPkg.pnpm ?? {}), overrides };
writeFileSync(rootPkgPath, JSON.stringify(rootPkg, null, '\t') + '\n');

console.log(`OsaSwap ${commit.slice(0, 7)}: ${seen.size} files -> packages/widget/osaswap/ (${osaTests.length} of them OsaSwap tests)`);
console.log(`packages: ${[...packages].sort().join(' ')}`);
console.log(pinned.length ? `pinned to OsaSwap's lockfile:\n  ${pinned.join('\n  ')}` : 'versions: as OsaSwap');
console.log(`overrides: ${Object.keys(overrides).length} (OsaSwap's own + its runtime tree: ${versionsOf.size} packages)`);
if (undeclared.length) {
	console.log(`imported by OsaSwap's code but not in the widget's package.json: ${undeclared.join(' ')}`);
	process.exitCode = 1;
}
if (missing.length) {
	console.log(`unresolved (${missing.length}):\n  ${missing.join('\n  ')}`);
}
