/**
 * The host app's own Hive login, for apps that already have one (PeakD,
 * Ecency, Keychain...), as 0.0.x took it: the card signs as the app's user
 * instead of asking them to connect again.
 *
 *   el.aioha = aioha        an Aioha instance with a user logged in, or
 *   el.username = 'alice'
 *   el.onBroadcast = async (ops, keyType) => txId     any signer
 *
 * onBroadcast wins over aioha, as in 0.0.x. The login goes where OsaSwap's own
 * Hive login goes: its auth store, with the Aioha the swap signs through. So
 * every swap builds and signs as on osaswap.com (send() calls
 * signAndBroadcastTx(ops, active) on it). While a host login is set, the
 * card's account menu has no Switch user or Log out: the app owns the login.
 *
 * Loaded with the app (after configure()), like the OsaSwap modules it uses.
 */
import { get, type Writable } from 'svelte/store';
import * as authStore from '$lib/auth/store';
import { feeAccountDid } from '../shims/config';
import { signStarted, signEnded } from './signing';

/** OsaSwap's Auth (src/lib/auth/store.ts), the fields set here. */
type AuthValue = {
	address: string;
	username?: string;
	did: string;
	logout: () => Promise<void>;
	provider: 'aioha' | 'reown';
	openSettings: () => void;
	aioha?: unknown;
	/** Set on the host app's login only. The account chip reads it (an object
	 *  compare would fail: OsaSwap keeps auth in $state, which proxies plain
	 *  objects). A login the reader made in the card keeps its own menu. */
	hostLogin?: true;
};
type Auth = { status: 'none' | 'pending' | 'authenticated'; value?: AuthValue };
const _hiveAuthStore = authStore._hiveAuthStore as Writable<Auth>;
const cleanUpAccountData = authStore.cleanUpAccountData as () => void;

/** Signs and broadcasts the operations; resolves to the transaction id. */
export type HostBroadcast = (
	ops: unknown[],
	keyType: string
) => Promise<string | { txId?: string; id?: string } | void>;

/** The part of an Aioha instance the card uses. */
export interface AiohaLike {
	getCurrentUser(): string | undefined;
	isLoggedIn(): boolean;
	signAndBroadcastTx(ops: unknown[], keyType: never): Promise<unknown>;
	on?(event: string, listener: () => void): unknown;
	off?(event: string, listener?: () => void): unknown;
}

export interface HostLogin {
	aioha?: AiohaLike | null;
	username?: string | null;
	onBroadcast?: HostBroadcast | null;
}


type OperationResult =
	| { success: true; result: string }
	| { success: false; error: string; errorCode: number };

/** What the auth store's `aioha` must answer for an onBroadcast login. The
 *  multi-account calls answer "none": the switcher is not offered then. */
export function broadcastSigner(username: string, onBroadcast: HostBroadcast) {
	return {
		getCurrentUser: () => username,
		isLoggedIn: () => true,
		async signAndBroadcastTx(ops: unknown[], keyType: unknown): Promise<OperationResult> {
			signStarted();
			try {
				const r = await onBroadcast(ops, String(keyType));
				const id = typeof r === 'string' ? r : (r?.txId ?? r?.id);
				if (!id) console.warn('onBroadcast resolved without a transaction id; the receipt shows none.');
				return { success: true, result: id ? String(id) : '' };
			} catch (e) {
				const code = (e as { code?: unknown })?.code;
				// A signer can fail after the broadcast (a backend timing out):
				// say so, so nobody reads the error as "nothing happened" and swaps
				// again. A user's own refusal (4001) broadcast nothing.
				const m = e instanceof Error ? e.message : String(e);
				return {
					success: false,
					error:
						code === 4001
							? m
							: `${m} (the swap may already be on chain: check the account history before trying again)`,
					errorCode: typeof code === 'number' ? code : 5000
				};
			} finally {
				signEnded();
			}
		},
		getOtherLogins: () => ({}),
		switchUser: () => false,
		removeOtherLogin: () => undefined,
		logout: async () => ({ success: true }),
		on() {
			return this;
		},
		off() {
			return this;
		}
	};
}

const WATCHED = ['connect', 'account_changed', 'disconnect'] as const;

type Signer = { aioha: AiohaLike; user(): string | undefined; watch?(f: () => void): () => void };

/** The signer a host login gives, or null when it gives none (logged with why). */
export function hostSigner(h: HostLogin): Signer | null {
	if (h.onBroadcast) {
		const did = feeAccountDid(h.username ?? null);
		if (!did) {
			console.error(
				`onBroadcast needs username, the Hive account it signs for (got ${JSON.stringify(h.username ?? null)}); the card's own login is used.`
			);
			return null;
		}
		const name = did.replace(/^hive:/, '');
		return { aioha: broadcastSigner(name, h.onBroadcast) as unknown as AiohaLike, user: () => name };
	}
	const a = h.aioha;
	if (!a) return null;
	if (typeof a.signAndBroadcastTx !== 'function' || typeof a.getCurrentUser !== 'function') {
		console.error('aioha is not an Aioha instance; the card\'s own login is used.');
		return null;
	}
	return {
		aioha: a,
		user: () => (a.isLoggedIn?.() !== false ? a.getCurrentUser() : undefined),
		// Aioha's events: connect (a first login), account_changed (a switch or
		// another login), disconnect (logout).
		watch(f) {
			for (const e of WATCHED) a.on?.(e, f);
			return () => {
				for (const e of WATCHED) a.off?.(e, f);
			};
		}
	};
}

let detach: (() => void) | null = null;

function ownsStore(signer: Signer | null): boolean {
	const cur = get(_hiveAuthStore);
	return !!signer && cur.status === 'authenticated' && cur.value?.aioha === signer.aioha;
}
let current: Signer | null = null;

function setUser(signer: Signer) {
	const user = signer.user();
	const cur = get(_hiveAuthStore);
	if (!user) {
		// The app's user logged out. Only the app's own login is taken away: a
		// login the reader made in the card since stays.
		if (ownsStore(signer)) {
			cleanUpAccountData();
			_hiveAuthStore.set({ status: 'none' });
		}
		return;
	}
	// Another account must not inherit the last one's balances and pending
	// transactions (what OsaSwap's own account_changed does).
	if (cur.status === 'authenticated' && cur.value?.address !== user) cleanUpAccountData();
	const value: AuthValue = {
		address: user,
		username: user,
		did: `hive:${user}`,
		provider: 'aioha',
		// The app owns the login: the card offers no Log out (AccountChip).
		logout: async () => undefined,
		openSettings: () => undefined,
		aioha: signer.aioha,
		hostLogin: true
	};
	_hiveAuthStore.set({ status: 'authenticated', value });
}

/** Applies the host login, or takes it away when it gives none. */
export function applyHostLogin(h: HostLogin): void {
	detach?.();
	detach = null;
	const signer = hostSigner(h);
	const before = current;
	current = signer;
	if (!signer) {
		if (before) {
			if (ownsStore(before)) {
				cleanUpAccountData();
				_hiveAuthStore.set({ status: 'none' });
			}
		}
		return;
	}
	setUser(signer);
	detach = signer.watch?.(() => setUser(signer)) ?? null;
}
