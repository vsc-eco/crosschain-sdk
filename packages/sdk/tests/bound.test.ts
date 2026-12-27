import { afterEach, describe, expect, it, vi } from 'vitest';
import { bounded } from '../src/bound';

/**
 * The 10 s bound on the fee-account check. The timer must go with the
 * check: left behind, it kept a Node process alive 10 s after the last call,
 * and when it fired it dropped the confirmed yes, so the next call asked
 * Hive again.
 */
afterEach(() => vi.useRealTimers());

describe('bounded', () => {
	it('a check that answers: its value, no timer left, onTimeout never runs', async () => {
		vi.useFakeTimers();
		const onTimeout = vi.fn(() => new Error('late'));
		expect(await bounded(Promise.resolve(true), 10_000, onTimeout)).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(onTimeout).not.toHaveBeenCalled();
	});

	it('a check that fails: its error, no timer left', async () => {
		vi.useFakeTimers();
		const onTimeout = vi.fn(() => new Error('late'));
		await expect(
			bounded(Promise.reject(new Error('no account')), 10_000, onTimeout)
		).rejects.toThrow('no account');
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(onTimeout).not.toHaveBeenCalled();
	});

	it('a check that never answers: refused at the bound with onTimeout’s error, once', async () => {
		vi.useFakeTimers();
		const onTimeout = vi.fn(() => new Error('Hive did not answer in 10 s'));
		const p = bounded(new Promise(() => {}), 10_000, onTimeout);
		const seen = expect(p).rejects.toThrow('Hive did not answer in 10 s');
		await vi.advanceTimersByTimeAsync(9_999);
		expect(onTimeout).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		await seen;
		expect(onTimeout).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});
