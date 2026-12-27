/**
 * The host app's login (src/hostLogin.ts) in OsaSwap's own auth store, signed
 * through OsaSwap's own executeTx (what send() calls for every Hive-signed
 * swap). Nothing is broadcast: the signers here record.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import * as store from '$lib/auth/store';
import * as balance from '$lib/stores/currentBalance';
import { executeTx } from '$lib/magiTransactions/hive';
import { applyHostLogin } from '../src/hostLogin';
import { OUTCOME_UNKNOWN } from '$lib/magiTransactions/outcomeUnknown';

type Auth = { status: string; value?: { address: string; did: string; provider: string; aioha?: unknown; hostLogin?: true } };
const auth = () => get(store._hiveAuthStore as never) as Auth;
const setAuth = (a: Auth) => (store._hiveAuthStore as { set(a: Auth): void }).set(a);
const OPS = [['custom_json', { id: 'vsc.call', json: '{}' }]];

/** A stand-in for an Aioha instance: login state plus its events. */
function fakeAioha(user: string | undefined) {
	const listeners: Record<string, Array<() => void>> = {};
	const a = {
		user,
		sent: [] as Array<[unknown, unknown]>,
		getCurrentUser: () => a.user,
		isLoggedIn: () => !!a.user,
		async signAndBroadcastTx(ops: unknown, key: unknown) {
			a.sent.push([ops, key]);
			return { success: true, result: 'aiohatx' };
		},
		on(e: string, f: () => void) {
			(listeners[e] ??= []).push(f);
		},
		off(e: string, f?: () => void) {
			listeners[e] = f ? (listeners[e] ?? []).filter((x) => x !== f) : [];
		},
		emit(e: string) {
			for (const f of listeners[e] ?? []) f();
		},
		count: (e: string) => (listeners[e] ?? []).length
	};
	return a;
}

beforeEach(() => {
	applyHostLogin({});
	setAuth({ status: 'none' });
});

describe('onBroadcast + username', () => {
	it('logs the user in where OsaSwap keeps its Hive login', () => {
		applyHostLogin({ username: '@Alice', onBroadcast: async () => 'tx1' });
		expect(auth().status).toBe('authenticated');
		expect(auth().value).toMatchObject({ address: 'alice', did: 'hive:alice', provider: 'aioha' });
		expect(auth().value!.hostLogin).toBe(true);
	});

	it("OsaSwap's executeTx signs through it with the active key", async () => {
		const onBroadcast = vi.fn(async () => 'tx1');
		applyHostLogin({ username: 'alice', onBroadcast });
		const res = await executeTx(auth().value!.aioha as never, OPS as never);
		expect(onBroadcast).toHaveBeenCalledWith(OPS, 'active');
		expect(res).toEqual({ success: true, result: 'tx1' });
	});

	it('takes { txId } or { id } as the result too', async () => {
		applyHostLogin({ username: 'alice', onBroadcast: async () => ({ txId: 'tx2' }) });
		expect(await executeTx(auth().value!.aioha as never, OPS as never)).toEqual({ success: true, result: 'tx2' });
		applyHostLogin({ username: 'alice', onBroadcast: async () => ({ id: 'tx3' }) });
		expect(await executeTx(auth().value!.aioha as never, OPS as never)).toEqual({ success: true, result: 'tx3' });
	});

	it('a rejected broadcast is a failed send with its message and code', async () => {
		const err = Object.assign(new Error('User cancelled'), { code: 4001 });
		applyHostLogin({ username: 'alice', onBroadcast: async () => Promise.reject(err) });
		expect(await executeTx(auth().value!.aioha as never, OPS as never)).toEqual({
			success: false,
			error: 'User cancelled',
			errorCode: 4001
		});
	});

	it('a signer failing for any other reason says the swap may be on chain', async () => {
		applyHostLogin({ username: 'alice', onBroadcast: async () => Promise.reject(new Error('backend lost the connection')) });
		const r = (await executeTx(auth().value!.aioha as never, OPS as never)) as { error: string; errorCode: number };
		expect(r.error).toMatch(/^backend lost the connection \(the swap may already be on chain/);
		expect(r.errorCode).toBe(5000);
	});

	it('a signer that timed out gets OsaSwap\'s own words: not known whether it was sent', async () => {
		applyHostLogin({ username: 'alice', onBroadcast: async () => Promise.reject(new Error('backend timed out')) });
		const r = (await executeTx(auth().value!.aioha as never, OPS as never)) as { success: boolean; error: string };
		expect(r.success).toBe(false);
		expect(r.error).toBe(OUTCOME_UNKNOWN);
	});

	it('without a valid username it does not log anyone in', () => {
		const e = vi.spyOn(console, 'error').mockImplementation(() => {});
		applyHostLogin({ onBroadcast: async () => 'tx' });
		applyHostLogin({ username: 'not a name!', onBroadcast: async () => 'tx' });
		expect(auth().status).toBe('none');
		expect(e).toHaveBeenCalledTimes(2);
		e.mockRestore();
	});

	it('wins over aioha, as in 0.0.x', async () => {
		const a = fakeAioha('bob');
		const onBroadcast = vi.fn(async () => 'tx1');
		applyHostLogin({ aioha: a, username: 'alice', onBroadcast });
		expect(auth().value!.address).toBe('alice');
		await executeTx(auth().value!.aioha as never, OPS as never);
		expect(onBroadcast).toHaveBeenCalledOnce();
		expect(a.sent).toEqual([]);
	});

	it('the multi-account calls answer "none" (no switcher for it)', () => {
		applyHostLogin({ username: 'alice', onBroadcast: async () => 'tx' });
		const s = auth().value!.aioha as { getOtherLogins(): object; switchUser(n: string): boolean };
		expect(s.getOtherLogins()).toEqual({});
		expect(s.switchUser('bob')).toBe(false);
	});
});

describe('aioha', () => {
	it('signs with the instance itself', async () => {
		const a = fakeAioha('carol');
		applyHostLogin({ aioha: a });
		expect(auth().value).toMatchObject({ address: 'carol', did: 'hive:carol' });
		expect(auth().value!.aioha).toBe(a);
		expect(await executeTx(a as never, OPS as never)).toEqual({ success: true, result: 'aiohatx' });
		expect(a.sent).toEqual([[OPS, 'active']]);
	});

	it("follows the app's account switch and logout", () => {
		const a = fakeAioha('carol');
		applyHostLogin({ aioha: a });
		a.user = 'dave';
		a.emit('account_changed');
		expect(auth().value!.address).toBe('dave');
		a.user = undefined;
		a.emit('disconnect');
		expect(auth().status).toBe('none');
		a.user = 'erin';
		a.emit('account_changed');
		expect(auth().value!.address).toBe('erin');
	});

	it('a logged-out instance leaves the card logged out (its own Connect shows)', () => {
		applyHostLogin({ aioha: fakeAioha(undefined) });
		expect(auth().status).toBe('none');
	});

	it('a login in the app after the instance was passed reaches the card (connect)', () => {
		const a = fakeAioha(undefined);
		applyHostLogin({ aioha: a });
		a.user = 'gina';
		a.emit('connect');
		expect(auth().value).toMatchObject({ address: 'gina', did: 'hive:gina' });
	});

	it("a logout in the app does not undo a login the reader made in the card", () => {
		const a = fakeAioha(undefined);
		applyHostLogin({ aioha: a });
		const own = { address: 'frank', did: 'hive:frank', provider: 'aioha', aioha: { own: true } };
		setAuth({ status: 'authenticated', value: own });
		a.emit('disconnect');
		expect(auth().value).toBe(own);
		expect(auth().value!.hostLogin).toBeUndefined(); // the chip keeps its menu
	});

	it('one listener at a time, and none once the login is taken away', () => {
		const a = fakeAioha('carol');
		applyHostLogin({ aioha: a });
		applyHostLogin({ aioha: a });
		expect(a.count('account_changed')).toBe(1);
		expect(a.count('connect')).toBe(1);
		expect(a.count('disconnect')).toBe(1);
		applyHostLogin({});
		expect(a.count('account_changed')).toBe(0);
		expect(a.count('connect')).toBe(0);
		expect(auth().status).toBe('none');
	});

	it('something that is not an Aioha instance is refused', () => {
		const e = vi.spyOn(console, 'error').mockImplementation(() => {});
		applyHostLogin({ aioha: { getCurrentUser: () => 'x' } as never });
		expect(auth().status).toBe('none');
		expect(e).toHaveBeenCalledOnce();
		e.mockRestore();
	});
});

describe('switching accounts clears the last one', () => {
	// cleanUpAccountData() resets OsaSwap's balance store to loading.
	const loaded = () => (balance.accountBalance as { set(v: object): void }).set({ loading: false, bal: {} });
	const cleared = () => (get(balance.accountBalance as never) as { loading: boolean }).loading;

	it('clears on a different account, not on the same one', () => {
		const a = fakeAioha('carol');
		loaded();
		applyHostLogin({ aioha: a });
		expect(cleared()).toBe(false);
		a.emit('account_changed');
		expect(cleared()).toBe(false);
		a.user = 'dave';
		a.emit('account_changed');
		expect(cleared()).toBe(true);
	});

	it("clears when the app's login replaces another account's", () => {
		setAuth({ status: 'authenticated', value: { address: 'frank', did: 'hive:frank', provider: 'aioha' } });
		loaded();
		applyHostLogin({ username: 'alice', onBroadcast: async () => 'tx' });
		expect(cleared()).toBe(true);
	});
});
