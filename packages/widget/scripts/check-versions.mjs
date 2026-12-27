#!/usr/bin/env node
/**
 * Every library in the built widget must be a version osaswap.com ships.
 *
 * Reads the build's sourcemaps (every bundled file, with the package and
 * version it came from) and osaswap/RUNTIME_VERSIONS.json (OsaSwap's runtime
 * tree at the synced commit, written by scripts/sync-osaswap.mjs). Fails on
 * any bundled package@version OsaSwap does not have.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const allowed = JSON.parse(readFileSync(join(root, 'osaswap', 'RUNTIME_VERSIONS.json'), 'utf8'));

const maps = [];
(function walk(dir) {
	for (const f of readdirSync(dir)) {
		const p = join(dir, f);
		if (statSync(p).isDirectory()) walk(p);
		else if (f.endsWith('.js.map')) maps.push(p);
	}
})(join(root, 'dist'));
if (!maps.length) {
	console.error('check-versions: no sourcemaps in dist/ (build first)');
	process.exit(1);
}

const bundled = new Map();
for (const m of maps) {
	for (const src of JSON.parse(readFileSync(m, 'utf8')).sources ?? []) {
		const hit = src.match(/node_modules\/\.pnpm\/([^/]+)\/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
		if (!hit) continue;
		const name = hit[2];
		const version = hit[1].slice(name.replace('/', '+').length + 1).split('_')[0];
		if (!bundled.has(name)) bundled.set(name, new Set());
		bundled.get(name).add(version);
	}
}

const wrong = [];
for (const [name, versions] of bundled) {
	for (const v of versions) {
		if (!allowed[name]?.includes(v)) wrong.push(`${name}@${v} (OsaSwap: ${allowed[name]?.join(', ') ?? 'none'})`);
	}
}
if (wrong.length) {
	console.error(`check-versions: ${wrong.length} bundled versions osaswap.com does not ship:\n  ${wrong.join('\n  ')}`);
	process.exit(1);
}
console.log(`check-versions: all ${bundled.size} bundled packages are OsaSwap's versions`);
