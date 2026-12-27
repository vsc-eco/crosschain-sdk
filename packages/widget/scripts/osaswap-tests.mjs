#!/usr/bin/env node
/**
 * Run OsaSwap's own tests against the copy (vitest.osaswap.config.ts) and
 * compare what fails with tests/osaswap/known-differences.json.
 *
 * Every entry there is a test that checks something the embed changes on
 * purpose (the fee's label, the storage namespace, the fixed network and node
 * keys, the missing OsaSwap server), each with its reason. The run fails when
 * any OTHER test fails (OsaSwap's behaviour changed under the widget) or when a
 * listed test passes (the list is out of date and would hide a real change).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..');
const known = JSON.parse(readFileSync(join(pkg, 'tests/osaswap/known-differences.json'), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'osaswap-tests-'));
const out = join(dir, 'report.json');
try {
	execFileSync(
		'npx',
		['vitest', 'run', '-c', 'vitest.osaswap.config.ts', '--reporter=json', `--outputFile=${out}`],
		{ cwd: pkg, stdio: ['ignore', 'ignore', 'inherit'] }
	);
} catch {
	// Failures are expected (the known differences); the report says which.
}
const report = JSON.parse(readFileSync(out, 'utf8'));
rmSync(dir, { recursive: true, force: true });

const failed = new Set();
let passed = 0;
for (const file of report.testResults) {
	const f = relative(pkg, file.name);
	if (file.status === 'failed' && file.assertionResults.length === 0) failed.add(`${f} > (file)`);
	for (const t of file.assertionResults) {
		if (t.status === 'passed') passed++;
		if (t.status === 'failed') failed.add(`${f} > ${t.fullName}`);
	}
}
const expected = new Map(known.map((k) => [k.test, k.why]));
const unexpected = [...failed].filter((t) => !expected.has(t));
const nowPassing = [...expected.keys()].filter((t) => !failed.has(t));

console.log(
	`OsaSwap's tests on the copy: ${passed} pass, ${failed.size} fail (${failed.size - unexpected.length} known differences)`
);
if (unexpected.length) console.log(`\nFAILING, not a known difference:\n  ${unexpected.join('\n  ')}`);
if (nowPassing.length)
	console.log(`\nListed as a known difference but passing (update the list):\n  ${nowPassing.join('\n  ')}`);
process.exit(unexpected.length || nowPassing.length ? 1 : 0);
