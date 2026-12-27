import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PATCHES } from '../shims/patches';

const OSA = join(__dirname, '..', 'osaswap');

describe('PATCHES still fit the synced OsaSwap copy', () => {
	it.each(PATCHES.map((p, i) => [i, p.file, p] as const))('#%i %s', (_i, file, p) => {
		const code = readFileSync(join(OSA, file), 'utf8');
		expect(code.split(p.find).length - 1).toBe(1);
	});

	it('no two patches share an anchor in one file', () => {
		const seen = new Set<string>();
		for (const p of PATCHES) {
			const k = p.file + '\0' + p.find;
			expect(seen.has(k)).toBe(false);
			seen.add(k);
		}
	});
});
