/**
 * The copied OsaSwap code keeps its preferences in localStorage. In an embed
 * that is the INTEGRATOR's origin, so the widget gives it its own namespace
 * (`osaswap-widget:` + key) and answers the keys that are the widget's to set:
 *
 * - `vsc-network-id`: the widget's network attribute, never a stored toggle;
 * - the testnet unit names, from the same network;
 * - the node overrides OsaSwap's Preferences page writes: none in a widget, so
 *   node choice is always automatic (fresh nodes, as OsaSwap's default).
 */
import { widgetConfig } from './config';
import { nodesFor } from '$lib/nodeSelection/env';

/** The automatic node picks (select.ts node-auto-*): in an embed they sit in
 *  the host origin's storage, writable by any of its scripts, so a stored pick
 *  is used only when it is one of the nodes the picker chooses from. */
const AUTO_PICK = /^node-auto-(indexer|vsc|hive)(-testnet)?$/;
const bare = (u: string) => u.trim().replace(/\/+$/, '');
function knownPick(key: string, value: string | null): string | null {
	const m = AUTO_PICK.exec(key);
	if (!m || value == null) return value;
	const list = nodesFor(m[1] as 'indexer' | 'vsc' | 'hive', m[2] ? 'vsc-testnet' : 'vsc-mainnet');
	return list.map(bare).includes(bare(value)) ? value : null;
}

/** OsaSwap's pending-transaction list (localStorageTxs.ts) gains one entry
 *  per swap and is pruned only when the site's history page reads it, which an
 *  embed and the SDK never do: a long-running client grew it without end. The
 *  newest TX_LIST_MAX entries are kept. */
const TX_LIST_MAX = 200;
function boundedTxList(key: string, value: string): string {
	if (key !== 'transactions') return value;
	try {
		const list = JSON.parse(value);
		return Array.isArray(list) && list.length > TX_LIST_MAX
			? JSON.stringify(list.slice(-TX_LIST_MAX))
			: value;
	} catch {
		return value;
	}
}

const PREFIX = 'osaswap-widget:';
const FIXED: Record<string, () => string | null> = {
	'vsc-network-id': () => widgetConfig.network,
	'prefs-tests': () => (widgetConfig.network === 'vsc-testnet' ? 'TESTS' : null),
	'prefs-tbd': () => (widgetConfig.network === 'vsc-testnet' ? 'TBD' : null),
	'vsc-gql-url': () => null,
	'magi-indexer-url': () => null,
	'hive-api': () => null,
	'node-mode-indexer': () => null,
	'node-mode-vsc': () => null,
	'node-mode-hive': () => null
};

function real(): Storage | null {
	try {
		return typeof window !== 'undefined' ? window.localStorage : null;
	} catch {
		return null;
	}
}

const memory = new Map<string, string>();

function ownKeys(): string[] {
	const s = real();
	if (!s) return [...memory.keys()];
	const out: string[] = [];
	for (let i = 0; i < s.length; i++) {
		const k = s.key(i);
		if (k?.startsWith(PREFIX)) out.push(k.slice(PREFIX.length));
	}
	return out;
}

export const osaLocalStorage: Storage = {
	get length() {
		return ownKeys().length;
	},
	key(i: number) {
		return ownKeys()[i] ?? null;
	},
	getItem(key: string) {
		if (Object.hasOwn(FIXED, key)) return FIXED[key]();
		const s = real();
		return knownPick(key, s ? s.getItem(PREFIX + key) : (memory.get(key) ?? null));
	},
	setItem(key: string, value: string) {
		if (Object.hasOwn(FIXED, key)) return;
		value = boundedTxList(key, String(value));
		const s = real();
		if (s) s.setItem(PREFIX + key, String(value));
		else memory.set(key, String(value));
	},
	removeItem(key: string) {
		const s = real();
		if (s) s.removeItem(PREFIX + key);
		else memory.delete(key);
	},
	clear() {
		for (const k of ownKeys()) this.removeItem(k);
	}
};
