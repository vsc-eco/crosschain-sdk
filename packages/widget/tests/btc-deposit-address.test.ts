/**
 * ALTERA-BTC-BOT-SINGLE-SOURCE-1 / R6-INACTIVE-GEN, through the embed.
 *
 * OsaSwap's own depositAddress.test.ts pins the request to OsaSwap's server
 * route (/api/gql with x-gql-upstream), which an embed does not have: the
 * fetch shim answers that route by calling the node itself. So those four
 * cases are listed as known differences and run again here, with the same
 * mainnet vault state (12-08) and addresses, stubbed where the embed's request
 * actually goes: each node's /api/v1/graphql.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifiedBtcDepositAddress } from '$lib/magiTransactions/bitcoin/depositAddress';
import { agreedReadTiming } from '$lib/nodeSelection/agreedRead';

agreedReadTiming.gapMs = 1;

const MAINNET_V =
	'00000000027d904166730f0846ee1a5ccb223d96629ad3979696a0a0a21067ba78535ef56a03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e13131404000000000000000000000000000ee370000ee38c00000001033249a854a8049903e5e36e828cfc7f8641e8fb6b04115d167046230fcf90339003aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e1313140100000000000ee357000ee3700000000000000000';
const MAINNET_STATE = {
	v: MAINNET_V,
	va: '00000001',
	pubkey: '027d904166730f0846ee1a5ccb223d96629ad3979696a0a0a21067ba78535ef56a',
	backupkey: '03aa1f2fcdb6a3903db82bbfaa3397417bc866ba607e9c84df63b893133e131314'
};
const MILO = 'deposit_to=hive:milo-hpr';
const MILO_GEN1 = 'bc1q4myf2c7mp2cjp7xv3y3kr52vek60yr5tdpewagxrylqe9wrzqq8svatwdj';
const MILO_GEN0 = 'bc1qsl6vfdx2sxmaxll826q2z8jpntun9ulh49yayfr38nlwrd7l0kzqquf0mt';
const STUB = 'bc1qf87mytrp3dj9sm2y2yensj3g454n3p6k2t6sr5';
const HEAD = 112_350_950;
const OKI = 'https://api.okinoko.io';
const MILO_NODE = 'https://magi.milohpr.com';

type Reply = { block: number; state: Record<string, string | null> };
const replies = new Map<string, Reply>();
const asked: string[] = [];

beforeEach(() => {
	replies.clear();
	asked.length = 0;
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: { body: string }) => {
			asked.push(url);
			const node = url.replace(/\/api\/v1\/graphql$/, '');
			expect(url).toBe(`${node}/api/v1/graphql`);
			expect(JSON.parse(init.body).variables).toEqual({
				c: 'vsc1BdrQ6EtbQ64rq2PkPd21x4MaLnVRcJj85d',
				k: ['v', 'va', 'pubkey', 'backupkey']
			});
			const r = replies.get(node);
			if (!r) throw new TypeError('fetch failed');
			return new Response(
				JSON.stringify({
					data: { localNodeInfo: { last_processed_block: r.block }, getStateByKeys: r.state }
				})
			);
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

describe('verifiedBtcDepositAddress, through the embed', () => {
	it("the bot's address for the active generation: shown", async () => {
		replies.set(OKI, { block: HEAD, state: MAINNET_STATE });
		replies.set(MILO_NODE, { block: HEAD, state: MAINNET_STATE });
		expect(await verifiedBtcDepositAddress(MILO, MILO_GEN1, 'mainnet')).toBe(MILO_GEN1);
		// The nodes themselves were asked, never a page-relative URL.
		expect(asked.every((u) => u.startsWith('https://'))).toBe(true);
	});

	it('R6-INACTIVE-GEN: an older generation still credited until its purge: refused', async () => {
		replies.set(OKI, { block: HEAD, state: MAINNET_STATE });
		replies.set(MILO_NODE, { block: HEAD, state: MAINNET_STATE });
		await expect(verifiedBtcDepositAddress(MILO, MILO_GEN0, 'mainnet')).rejects.toThrow(
			"not the Bitcoin contract's address"
		);
	});

	it('agreed keys with no usable active generation: refused, nothing derived', async () => {
		const broken = { ...MAINNET_STATE, v: null };
		replies.set(OKI, { block: HEAD, state: broken });
		replies.set(MILO_NODE, { block: HEAD, state: broken });
		await expect(verifiedBtcDepositAddress(MILO, MILO_GEN0, 'mainnet')).rejects.toThrow(
			'no usable active keys'
		);
	});

	it("any other address, or another instruction's: refused", async () => {
		replies.set(OKI, { block: HEAD, state: MAINNET_STATE });
		replies.set(MILO_NODE, { block: HEAD, state: MAINNET_STATE });
		for (const bad of [STUB, 'not-a-bitcoin-address', ''])
			await expect(verifiedBtcDepositAddress(MILO, bad, 'mainnet')).rejects.toThrow(
				"not the Bitcoin contract's address"
			);
		await expect(
			verifiedBtcDepositAddress('deposit_to=hive:someoneelse', MILO_GEN1, 'mainnet')
		).rejects.toThrow("not the Bitcoin contract's address");
	});

	it('one node alone is not enough: refused', async () => {
		replies.set(OKI, { block: HEAD, state: MAINNET_STATE });
		await expect(verifiedBtcDepositAddress(MILO, MILO_GEN1, 'mainnet')).rejects.toThrow(
			'could not be confirmed by two Magi nodes'
		);
	});
});
