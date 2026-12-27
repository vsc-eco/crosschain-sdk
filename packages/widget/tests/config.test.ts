import { afterEach, describe, expect, it } from 'vitest';
import { configure, feeAccountDid, feeActive, feeBpsFrom, widgetConfig } from '../shims/config';

afterEach(() => configure({ feeBeneficiary: null, feeBps: 0, network: 'vsc-mainnet' }));

describe('feeAccountDid: the fee account an integrator types', () => {
	it.each([
		['myapp', 'hive:myapp'],
		['@myapp', 'hive:myapp'],
		['hive:myapp', 'hive:myapp'],
		['  MyApp ', 'hive:myapp'],
		['altera.app', 'hive:altera.app'],
		['a-b.cde', 'hive:a-b.cde'],
		['abcdefghijklmnop', 'hive:abcdefghijklmnop'],
		// Hive itself allows a double hyphen, and so does OsaSwap's receiver check.
		['a--b', 'hive:a--b']
	])('takes %j as %j', (raw, did) => {
		expect(feeAccountDid(raw)).toBe(did);
	});

	it.each([
		'',
		'ab',
		'abcdefghijklmnopq',
		'1abc',
		'abc-',
		'ab.cde',
		'abc..def',
		'abc_def',
		'did:pkh:eip155:1:0x1111111111111111111111111111111111111111',
		'0x1111111111111111111111111111111111111111'
	])('refuses %j', (raw) => {
		expect(feeAccountDid(raw)).toBeNull();
	});
});

describe('feeBpsFrom', () => {
	it.each([
		['25', 25],
		[25, 25],
		['25.9', 25],
		['1000', 1000],
		['1001', 1000],
		['99999', 1000],
		['0', 0],
		['-5', 0],
		['abc', 0],
		[undefined, 0],
		['', 0]
	])('%j -> %j', (raw, bps) => {
		expect(feeBpsFrom(raw)).toBe(bps);
	});
});

describe('configure', () => {
	it('drops the rate when there is no account', () => {
		configure({ feeBeneficiary: null, feeBps: 50 });
		expect(widgetConfig.feeBps).toBe(0);
		expect(feeActive()).toBe(false);
	});
	it('caps the rate at the router limit', () => {
		configure({ feeBeneficiary: 'hive:myapp', feeBps: 5000 });
		expect(widgetConfig.feeBps).toBe(1000);
		expect(feeActive()).toBe(true);
	});
});
