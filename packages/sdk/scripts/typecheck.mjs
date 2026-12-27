#!/usr/bin/env node
/**
 * Type-check the SDK against OsaSwap's own sources (tsconfig.json maps $lib and
 * the shims as the build does). Fails on any error in the SDK's files or the
 * headless shims. Errors inside OsaSwap's copied files are listed but do not
 * fail: they come from checking OsaSwap's code outside its own SvelteKit
 * config, and the copy is OsaSwap's to change, not ours (svelte-check runs on
 * it in OsaSwap's own repo).
 */
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
let out = '';
try {
	out = execFileSync(join(pkg, 'node_modules/.bin/tsc'), ['-p', 'tsconfig.json', '--pretty', 'false'], {
		cwd: pkg,
		encoding: 'utf8'
	});
} catch (e) {
	out = `${e.stdout ?? ''}${e.stderr ?? ''}`;
}
const errors = out.split('\n').filter((l) => /error TS\d+/.test(l));
const ours = errors.filter((l) => !l.startsWith('../widget/osaswap/'));
const theirs = errors.length - ours.length;
if (theirs) console.log(`${theirs} type error(s) inside OsaSwap's copied files (not ours to change; listed with --verbose).`);
if (process.argv.includes('--verbose')) for (const l of errors.filter((x) => !ours.includes(x))) console.log('  ' + l);
if (ours.length) {
	console.log(`\n${ours.length} type error(s) in the SDK or its shims:\n  ${ours.join('\n  ')}`);
	process.exit(1);
}
console.log('SDK types: OK');
