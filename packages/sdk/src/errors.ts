/**
 * The error a swap call throws when OsaSwap would not let the swap through; its
 * message is OsaSwap's reason, as check() returns it. Kept out of engine.ts so
 * index.ts can export it without loading OsaSwap's modules early.
 */
export class SwapRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SwapRefused';
	}
}

/**
 * What a swap call throws when the signer failed. A signer can fail after it
 * broadcast (a backend timing out after posting), so only the user's own
 * refusal (code 4001: nothing was broadcast) is a SwapRefused; anything else
 * says the swap may be on chain, so nobody reads it as "not done" and swaps
 * again (the widget's rule for onBroadcast).
 */
export function signerFailed(e: unknown): Error {
	const m = e instanceof Error ? e.message : String(e);
	if ((e as { code?: unknown } | null)?.code === 4001) return new SwapRefused(m);
	return new Error(
		`${m} (the swap may already be on chain: check the account history before trying again)`
	);
}
