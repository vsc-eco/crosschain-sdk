#!/usr/bin/env node
/**
 * dist/index.d.ts, types.d.ts and errors.d.ts: declarations for the public API only.
 * They name nothing of OsaSwap's (index.ts keeps the engine's types to itself),
 * which this checks, so an integrator's compiler never has to see the copy.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'sdk-dts-'));
try {
	execFileSync(
		join(pkg, 'node_modules/.bin/tsc'),
		['-p', 'tsconfig.json', '--noEmit', 'false', '--declaration', '--emitDeclarationOnly', '--declarationMap', 'false', '--outDir', out],
		{ cwd: pkg, stdio: 'ignore' }
	);
} catch {
	// OsaSwap's copied files carry type errors of their own (scripts/typecheck.mjs);
	// the declarations are still emitted.
}
const base = join(out, 'sdk', 'src');
const PUBLIC = ['./types.js', './errors.js', '@vsc.eco/crosschain-core'];
for (const name of ['index.d.ts', 'types.d.ts', 'errors.d.ts']) {
	const text = readFileSync(join(base, name), 'utf8');
	const imports = [...text.matchAll(/from ['"]([^'"]+)['"]|import\(['"]([^'"]+)['"]\)/g)].map((m) => m[1] ?? m[2]);
	const foreign = imports.filter((s) => !PUBLIC.includes(s));
	if (foreign.length) throw new Error(`${name} names ${foreign.join(', ')}: the public types must not reach OsaSwap's code.`);
	writeFileSync(join(pkg, 'dist', name), text);
}
rmSync(out, { recursive: true, force: true });
console.log('dist/index.d.ts, dist/types.d.ts, dist/errors.d.ts');
