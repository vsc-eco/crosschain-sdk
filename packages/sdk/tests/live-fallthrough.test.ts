import { describe, expect, it } from 'vitest';

/**
 * Mainnet, read only (MAGI_LIVE=1). The signer is a stub: it records and
 * returns a fake id, nothing is broadcast.
 *
 * OsaSwap's send() re-reads which tokens the router can swap. When that read
 * fails, the token drops off its list and send() builds a plain deposit or
 * transfer of the OUTPUT amount instead of the swap (osaswap.com does the same:
 * Review shows "1 HBD -> 7,525 3SP" and the wallet is asked for "7525 HIVE" to
 * vsc.gateway; seen 23.12). The SDK checks the operations before the signer is
 * called, so the stub must never see them. OsaSwap's own code now asks another
 * listed node when one read fails, and refuses first when none answers ("Could
 * not confirm ... nothing was sent"); the SDK's check stays behind it.
 */
const LIVE = process.env.MAGI_LIVE === '1';
const USER = process.env.MAGI_LIVE_USER || 'lordbutterfly';

describe.skipIf(!LIVE)('a failed read inside send() never reaches the signer', () => {
	it('HBD -> 3SP: one failed router read still gives the same swap, all of them failing is refused, unsigned', async () => {
		const real = globalThis.fetch;
		let afterAccount = false;
		let reads = 0;
		let failAt = -1;
		let failTo = -1;
		let failed = false;
		globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => {
			const body = typeof init?.body === 'string' ? init.body : '';
			if (body.includes('get_accounts')) afterAccount = true;
			if (afterAccount && body.includes('asset-3sp')) {
				const i = reads++;
				if (failAt >= 0 && i >= failAt && i <= failTo) {
					failed = true;
					throw new TypeError('fetch failed (test)');
				}
			}
			return real(u, init);
		}) as typeof fetch;

		const signed: unknown[][] = [];
		const { createMagi, SwapRefused } = await import('../dist/index.js');
		const magi = createMagi({
			network: 'mainnet',
			fee: { account: 'altera.app', bps: 25 },
			aioha: {
				async signAndBroadcastTx(ops: unknown[]) {
					signed.push(ops);
					return { success: true, result: 'stub-not-broadcast' };
				}
			}
		});
		const req = {
			username: USER,
			from: { asset: 'hbd', network: 'hive' as const },
			to: { asset: '3sp', network: 'magi' as const },
			amount: '1'
		};
		try {
			await magi.buildSwap(req); // warm the caches, so both runs below read alike

			afterAccount = false;
			reads = 0;
			const ok = await magi.swap(req);
			expect(ok.txId).toBe('stub-not-broadcast');
			expect(signed.length).toBe(1);
			const n = reads;
			expect(n).toBeGreaterThan(0);

			afterAccount = false;
			reads = 0;
			failAt = failTo = n - 1; // send()'s own read: the last one
			const again = await magi.swap(req);
			expect(failed).toBe(true);
			expect(again.txId).toBe('stub-not-broadcast');
			expect(signed.length).toBe(2);
			// The same swap: input, output, receiver (the minimum moves with the pool).
			const call = (ops: unknown[]) => {
				const [, op] = ops[ops.length - 1] as [string, { json: string }];
				const { asset_in, asset_out, amount_in, recipient } = JSON.parse(JSON.parse(op.json).payload);
				return { first: ops[0], asset_in, asset_out, amount_in, recipient };
			};
			expect(call(signed[1])).toEqual(call(signed[0]));

			failed = false;
			afterAccount = false;
			reads = 0;
			failTo = Infinity; // and every node asked after it
			const err = await magi.swap(req).catch((e: unknown) => e);
			expect(failed).toBe(true);
			expect(err).toBeInstanceOf(SwapRefused);
			expect((err as Error).message).toMatch(
				/something other than this swap|Could not confirm the HBD to 3SP swap just now, so nothing was sent/
			);
			expect(signed.length).toBe(2);
		} finally {
			globalThis.fetch = real;
		}
	}, 180_000);
});
