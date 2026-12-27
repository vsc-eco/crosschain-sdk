// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { osaLocalStorage } from '../shims/storage';
import { configure } from '../shims/config';

beforeEach(() => localStorage.clear());
afterEach(() => configure({ network: 'vsc-mainnet' }));

describe('osaLocalStorage: the widget keeps its own keys on the host origin', () => {
	it('writes under its prefix and never the bare key', () => {
		osaLocalStorage.setItem('aiohaUsername', 'alice');
		expect(localStorage.getItem('osaswap-widget:aiohaUsername')).toBe('alice');
		expect(localStorage.getItem('aiohaUsername')).toBeNull();
		expect(osaLocalStorage.getItem('aiohaUsername')).toBe('alice');
	});

	it("does not read the host page's own keys", () => {
		localStorage.setItem('aiohaUsername', 'hostuser');
		expect(osaLocalStorage.getItem('aiohaUsername')).toBeNull();
	});

	it('clear() and length touch only its own keys', () => {
		localStorage.setItem('host-key', 'keep');
		osaLocalStorage.setItem('a', '1');
		osaLocalStorage.setItem('b', '2');
		expect(osaLocalStorage.length).toBe(2);
		expect([osaLocalStorage.key(0), osaLocalStorage.key(1)].sort()).toEqual(['a', 'b']);
		osaLocalStorage.clear();
		expect(osaLocalStorage.length).toBe(0);
		expect(localStorage.getItem('host-key')).toBe('keep');
	});

	it('answers the network from the element, not from storage', () => {
		localStorage.setItem('osaswap-widget:vsc-network-id', 'vsc-testnet');
		expect(osaLocalStorage.getItem('vsc-network-id')).toBe('vsc-mainnet');
		osaLocalStorage.setItem('vsc-network-id', 'vsc-testnet');
		expect(osaLocalStorage.getItem('vsc-network-id')).toBe('vsc-mainnet');
		configure({ network: 'vsc-testnet' });
		expect(osaLocalStorage.getItem('vsc-network-id')).toBe('vsc-testnet');
		expect(osaLocalStorage.getItem('prefs-tests')).toBe('TESTS');
	});

	it('has no node overrides (node choice stays automatic)', () => {
		localStorage.setItem('osaswap-widget:vsc-gql-url', 'https://evil.example/gql');
		localStorage.setItem('osaswap-widget:hive-api', 'https://evil.example');
		expect(osaLocalStorage.getItem('vsc-gql-url')).toBeNull();
		expect(osaLocalStorage.getItem('hive-api')).toBeNull();
	});

	it('treats keys named like Object members as plain keys', () => {
		for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
			expect(osaLocalStorage.getItem(k)).toBeNull();
			osaLocalStorage.setItem(k, 'v');
			expect(osaLocalStorage.getItem(k)).toBe('v');
		}
	});
});
