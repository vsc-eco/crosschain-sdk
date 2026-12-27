/**
 * Exports the widget's build-time patches add to OsaSwap's files
 * (packages/widget/shims/patches.ts). They are not in the copied source, so the
 * type checker is told about them here.
 */
export {};
declare module '$lib/magiTransactions/hive/vscOperations/swap' {
	/** Re-read the integrator fee from the widget config. */
	export function __osaApplyFee(): void;
}
