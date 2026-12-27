/**
 * The only edits made to OsaSwap's code, applied at build time.
 *
 * `osaswap/` is a byte-for-byte copy of OsaSwap at OSASWAP_COMMIT and is
 * never edited by hand. Where an embed must behave differently from the site,
 * and a shim module cannot do it from outside, the change is listed here:
 * the exact text to find, what replaces it, and why.
 *
 * Every `find` must occur EXACTLY ONCE in its file, or the build stops. So a
 * re-sync that changes one of these lines upstream fails loudly instead of
 * silently shipping the site's behaviour (OsaSwap's own fee) in a widget.
 */
export interface Patch {
	/** Path under osaswap/, e.g. src/lib/magiTransactions/hive/vscOperations/swap.ts */
	file: string;
	find: string;
	replace: string;
	why: string;
}

const CONFIG = 'osaswap-shims/config';

export const PATCHES: Patch[] = [
	// ---- The fee: the integrator's, not OsaSwap's ----------------------------
	{
		file: 'src/lib/magiTransactions/hive/vscOperations/swap.ts',
		find: "export const ALTERA_FEE_BENEFICIARY = 'hive:altera.app';\nexport const ALTERA_FEE_BPS = 25;",
		replace:
			`import { widgetConfig as __osaCfg, feeActive as __osaFeeActive } from '${CONFIG}';\n` +
			"export let ALTERA_FEE_BENEFICIARY = __osaCfg.feeBeneficiary ?? '';\n" +
			'export let ALTERA_FEE_BPS = __osaCfg.feeBps;\n' +
			'/** Widget: re-read the integrator fee after the element changes it. */\n' +
			'export function __osaApplyFee() {\n' +
			"\tALTERA_FEE_BENEFICIARY = __osaCfg.feeBeneficiary ?? '';\n" +
			'\tALTERA_FEE_BPS = __osaCfg.feeBps;\n' +
			'\tALTERA_FEE_ACTIVE = __osaFeeActive();\n' +
			'}',
		why:
			'OsaSwap charges its own 0.25% to hive:altera.app. A widget charges the integrator fee ' +
			'(fee-account / fee-bps), or nothing. Every card, Review, receipt and signer reads these ' +
			'three bindings, so changing them here moves every place the fee is shown or signed.'
	},
	{
		file: 'src/lib/magiTransactions/hive/vscOperations/swap.ts',
		find: 'export const ALTERA_FEE_ACTIVE = true;',
		replace: 'export let ALTERA_FEE_ACTIVE = __osaFeeActive();',
		why: 'The fee is on only when the integrator set an account and a rate.'
	},
	// ---- The fee's name on screen ----------------------------------------------
	{
		file: 'src/lib/sendswap/utils/swapFeeRows.ts',
		find: "\t\t\t`OsaSwap fee (${(p.alteraFeeBps / 100).toFixed(2)}%)`,\n\t\t\taltera,\n\t\t\t`OsaSwap's own fee for running the swap: ${(p.alteraFeeBps / 100).toFixed(2)}% of the swap, taken once, in HBD. Already taken out of the expected output above.`",
		replace:
			"\t\t\t`${__osaCfg.feeLabel} (${(p.alteraFeeBps / 100).toFixed(2)}%)`,\n\t\t\taltera,\n\t\t\t`The fee this app charges for the swap: ${(p.alteraFeeBps / 100).toFixed(2)}% of the swap, taken once, in HBD. Already taken out of the expected output above.`",
		why: 'The fee is the integrator\'s, so it is not called "OsaSwap fee".'
	},
	{
		file: 'src/lib/sendswap/utils/swapFeeRows.ts',
		find: "\t\t\tlabel: 'OsaSwap fee',\n\t\t\tvalue: 'Free',\n\t\t\tusd: null,\n\t\t\thint: \"OsaSwap's own fee for running the swap. Not charged on this swap.\"",
		replace:
			"\t\t\tlabel: __osaCfg.feeLabel,\n\t\t\tvalue: 'Free',\n\t\t\tusd: null,\n\t\t\thint: 'The fee this app charges for the swap. Not charged on this swap.'",
		why: 'Same row with no fee set.'
	},
	{
		file: 'src/lib/sendswap/utils/swapFeeRows.ts',
		find: '/** The OsaSwap fee as a share of `poolOutput`',
		replace: `import { widgetConfig as __osaCfg } from '${CONFIG}';\n/** The OsaSwap fee as a share of \`poolOutput\``,
		why: 'Import for the two label patches above.'
	},
	{
		file: 'src/lib/sendswap/stages/Complete.svelte',
		find: 'OsaSwap Fee ({(ALTERA_FEE_BPS / 100).toFixed(2)}%)',
		replace: '{__osaCfg.feeLabel} ({(ALTERA_FEE_BPS / 100).toFixed(2)}%)',
		why: 'Receipt: the integrator fee\'s name.'
	},
	{
		file: 'src/lib/sendswap/stages/Complete.svelte',
		find: "\timport { goto } from '$app/navigation';",
		replace: `\timport { goto } from '$app/navigation';\n\timport { widgetConfig as __osaCfg } from '${CONFIG}';`,
		why: 'Import for the receipt label.'
	},
	{
		file: 'src/lib/sendswap/stages/ReviewSwap.svelte',
		find: '<td class="sm-caption label">OsaSwap Fee ({alteraFeeLabelPct}%)</td>',
		replace: '<td class="sm-caption label">{__osaCfg.feeLabel} ({alteraFeeLabelPct}%)</td>',
		why: 'Review table: the integrator fee\'s name.'
	},
	{
		file: 'src/lib/sendswap/stages/ReviewSwap.svelte',
		find: '<span class="row-label">OsaSwap Fee ({alteraFeeLabelPct}%)</span>',
		replace: '<span class="row-label">{__osaCfg.feeLabel} ({alteraFeeLabelPct}%)</span>',
		why: 'Review rows: the integrator fee\'s name.'
	},
	{
		file: 'src/lib/sendswap/stages/ReviewSwap.svelte',
		find: "\timport { slipFeeRuleInForce } from '$lib/calc';",
		replace:
			`\timport { slipFeeRuleInForce } from '$lib/calc';\n\timport { widgetConfig as __osaCfg } from '${CONFIG}';\n` +
			"\timport { hostEmitter as __osaHostEmitter } from 'osaswap-shims/events';",
		why: 'Imports for the Review labels and the ETH send event.'
	},
	// ---- Events for the host page ------------------------------------------------
	{
		file: 'src/lib/sendswap/StepsMachine.svelte',
		find: "\tlet txId = $state('');",
		replace:
			"\tlet txId = $state('');\n" +
			"\tconst __osaEmit = __osaHostEmitter();\n" +
			"\t$effect(() => {\n\t\tif (txId) __osaEmit('submitted', { txId });\n\t});",
		why: 'osaswap-submitted on the host element whenever a send gets its id (all four places that set txId).'
	},
	{
		file: 'src/lib/sendswap/StepsMachine.svelte',
		find: '\t\tstatus = { message: s, isError: isError };',
		replace:
			'\t\tstatus = { message: s, isError: isError };\n' +
			"\t\tif (isError && s) __osaEmit('error', { message: s });",
		why: 'osaswap-error with the message the card shows.'
	},
	{
		file: 'src/lib/sendswap/StepsMachine.svelte',
		find: '<script lang="ts">',
		replace: '<script lang="ts">\n\timport { hostEmitter as __osaHostEmitter } from \'osaswap-shims/events\';',
		why: 'Import for the event patches.'
	},
	{
		file: 'src/lib/sendswap/StepsMachine.svelte',
		find: "\t\t\tmessage: 'Transaction canceled by the user',\n\t\t\tisError: true\n\t\t};",
		replace:
			"\t\t\tmessage: 'Transaction canceled by the user',\n\t\t\tisError: true\n\t\t};\n" +
			"\t\t__osaEmit('error', { message: 'Transaction canceled by the user' });",
		why: 'osaswap-error when the user cancels the wait (status set without setStatus).'
	},
	{
		file: 'src/lib/sendswap/stages/ReviewSwap.svelte',
		find: '\tlet ethSendError = $state<string | null>(null);',
		replace:
			'\tlet ethSendError = $state<string | null>(null);\n' +
			'\tconst __osaEmit = __osaHostEmitter();\n' +
			"\t$effect(() => {\n\t\tif (ethSendError) __osaEmit('error', { message: ethSendError });\n\t});",
		why: 'osaswap-error for a swap paid from Ethereum: its failure is shown by the Review dialog, not the steps status. (Its success reaches StepsMachine through onSent.)'
	},
	{
		file: 'src/lib/sendswap/components/BtcSwapDeposit.svelte',
		find: '\tlet sentTxId = $state<string | null>(null);',
		replace:
			'\tlet sentTxId = $state<string | null>(null);\n' +
			'\tconst __osaEmit = __osaHostEmitter();\n' +
			"\t$effect(() => {\n\t\tif (error) __osaEmit('error', { message: error });\n\t});\n" +
			"\t$effect(() => {\n\t\tif (sentTxId) __osaEmit('submitted', { txId: sentTxId });\n\t});\n" +
			"\t$effect(() => {\n\t\tif (address) __osaEmit('deposit-address', { address });\n\t});",
		why: 'A swap paid with Bitcoin: the deposit address shown, the wallet send (BTC wallet login), and failures. This dialog does not report to StepsMachine.'
	},
	{
		file: 'src/lib/sendswap/components/BtcSwapDeposit.svelte',
		find: "\timport { onMount, untrack } from 'svelte';",
		replace:
			"\timport { onMount, untrack } from 'svelte';\n\timport { hostEmitter as __osaHostEmitter } from 'osaswap-shims/events';",
		why: 'Import for the Bitcoin deposit events.'
	},
	// ---- The SDK runs these modules in Node too, where there is no page ----------
	{
		file: 'src/lib/stores/currentBalance.ts',
		find: '\t\tif (document.hidden) return;\n',
		replace: '\t\tif (globalThis.document?.hidden) return;\n',
		why: 'The balance loop of a bot: without a document this threw in a timer and ended the program.'
	},
	{
		file: 'src/lib/stores/currentBalance.ts',
		find: "\tdocument.addEventListener('visibilitychange', onVisible);",
		replace: "\tif (globalThis.document) document.addEventListener('visibilitychange', onVisible);\n\telse onVisible = null;",
		why: 'The same loop: nothing to listen to without a page, and nothing to take away at the end.'
	},
	// ---- Look: where the one CSS file orders two equal rules differently ----------
	{
		file: 'src/lib/sendswap/stages/SwapAmountField.svelte',
		find: '\t.input-field :global(.normal-wrapper .max-button-wrapper button) {',
		replace: '\t.input-field :global(.normal-wrapper .amount-input .max-button-wrapper button) {',
		why:
			"The swap card's Max chip (13px, 28px tall) and AmountInput's own Max rule are equally " +
			'specific, so the later one wins. On osaswap.com this rule comes later; in the widget\'s ' +
			'single stylesheet AmountInput comes later, and Max was drawn larger. One more class makes ' +
			'it win in both. Found by diffing the computed styles of every element against osaswap.com.'
	}
];
