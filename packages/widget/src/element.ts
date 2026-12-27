/**
 * <osaswap-swap>: OsaSwap's swap as an HTML element. One script tag, no code:
 *
 *   <script type="module" src=".../osaswap-swap.js"></script>
 *   <osaswap-swap fee-account="myapp" fee-bps="25"></osaswap-swap>
 *
 * Attributes (all optional):
 *   fee-account       Hive account that receives your fee (no @). Without it, no fee.
 *   fee-bps           your fee in basis points, 1-1000 (25 = 0.25%). Needs fee-account.
 *   fee-label         its name on the card, Review and receipt (default "App fee").
 *   network           "mainnet" (default) or "testnet".
 *
 * One widget per page: a second one does not start while the first is on the
 * page. The pair, the login, the fee and the dialogs are the page's, so two
 * cards would show one partner's fee and charge another's.
 *   reown-project-id  your Reown (WalletConnect) project; needed for phone/QR wallets.
 *   eth-rpc-url       an Ethereum RPC to read balances and gas through.
 *   from, to          the pair to open on: btc, eth, usdc, hive, hbd or a Magi token.
 *   theme             "dark" (default) or "light": OsaSwap's own two themes.
 *   heading="on"      show osaswap.com's "POWERED BY MAGI NETWORK / Swap native assets".
 *   tags="on"         show the three tags under the card.
 *   background="on"   osaswap.com's page panel behind the card.
 *                     Without these three the widget is the swap window alone.
 *   stylesheet        URL of osaswap-swap.css if you host it elsewhere; "none" if
 *                     you load it yourself.
 *
 * Properties, for an app that already has the user's Hive login (hostLogin.ts):
 *   el.aioha = aioha                      an Aioha instance with a user logged in, or
 *   el.username = 'alice'; el.onBroadcast = async (ops, keyType) => txId
 * The card then signs as that user, with no Connect step.
 */
import { configure, feeAccountDid, feeBpsFrom, widgetConfig, type WidgetNetwork } from '../shims/config';
import { osaLocalStorage } from '../shims/storage';
import type { HostLogin } from './hostLogin';
import { whenNoSignature } from './signing';

const TAG = 'osaswap-swap';
const STYLE_ID = 'osaswap-swap-css';
/** Set by the entry file (dist/osaswap-swap.js), which sits beside the CSS. */
let defaultStylesheet = '';

let started: { network: WidgetNetwork } | null = null;
/** The widget running on this page (one per page). */
let live: HTMLElement | null = null;
let appModule: Promise<typeof import('./app.svelte')> | null = null;

/** heading / tags / background: off unless set (the swap window alone). */
function shown(el: HTMLElement, name: string): boolean {
	const v = el.getAttribute(name);
	return v !== null && !/^(off|false|0|no|none)$/i.test(v.trim());
}

function themeOf(el: HTMLElement): 'dark' | 'light' {
	const v = el.getAttribute('theme')?.trim().toLowerCase();
	if (v && v !== 'dark' && v !== 'light')
		console.error(`<${TAG}>: theme="${v}" is not "dark" or "light"; dark is used.`);
	return v === 'light' ? 'light' : 'dark';
}

/** The network attribute; null for a value that is neither (a typo must never
 *  fall through to mainnet). */
function networkOf(el: HTMLElement): WidgetNetwork | null {
	const v = el.getAttribute('network')?.trim() ?? '';
	if (v === '' || /^(vsc-)?mainnet$/i.test(v)) return 'vsc-mainnet';
	if (/^(vsc-)?testnet$/i.test(v)) return 'vsc-testnet';
	return null;
}

function ensureStylesheet(el: HTMLElement) {
	const href = el.getAttribute('stylesheet')?.trim();
	if (href === 'none' || document.getElementById(STYLE_ID)) return;
	const link = document.createElement('link');
	link.id = STYLE_ID;
	link.rel = 'stylesheet';
	link.href = href || defaultStylesheet;
	document.head.appendChild(link);
}

function readFee(el: HTMLElement) {
	const account = feeAccountDid(el.getAttribute('fee-account'));
	const bps = feeBpsFrom(el.getAttribute('fee-bps'));
	if (el.hasAttribute('fee-account') && !account)
		console.error(`<${TAG}>: fee-account "${el.getAttribute('fee-account')}" is not a Hive account name; no fee is charged.`);
	if (el.hasAttribute('fee-bps') && Number(el.getAttribute('fee-bps')) > 1000)
		console.warn(`<${TAG}>: fee-bps is capped at 1000 (10%), the router's limit.`);
	if (bps > 0 && !el.hasAttribute('fee-account'))
		console.warn(`<${TAG}>: fee-bps needs fee-account (the Hive account that receives it); no fee is charged.`);
	return {
		feeBeneficiary: account,
		feeBps: account ? bps : 0,
		feeLabel: el.getAttribute('fee-label')?.trim() || 'App fee'
	};
}

/** Open on a pair: writes the same stored selection the swap screen reads. */
function seedPair(el: HTMLElement) {
	const from = el.getAttribute('from')?.trim().toLowerCase();
	const to = el.getAttribute('to')?.trim().toLowerCase();
	if (!from && !to) return;
	const KEY = 'altera-swap-selection-page';
	let sel: Record<string, string> = {};
	try {
		sel = JSON.parse(osaLocalStorage.getItem(KEY) ?? '{}') ?? {};
	} catch {
		sel = {};
	}
	if (from) {
		sel.fromCoin = from;
		delete sel.fromNetwork;
	}
	if (to) {
		sel.toCoin = to;
		delete sel.toNetwork;
	}
	osaLocalStorage.setItem(KEY, JSON.stringify(sel));
}

/**
 * Is the fee account a real Hive account? The fee is paid to its Magi balance;
 * a name nobody owns would take every user's fee for no one. Asked of the
 * same Hive nodes the swap uses; two that agree decide. Unknown (fewer than two
 * agree) counts as no: the card swaps without the integrator's fee.
 */
async function hiveAccountExists(did: string, network: WidgetNetwork): Promise<boolean> {
	const name = did.replace(/^hive:/, '');
	const { nodesFor } = await import('$lib/nodeSelection/env');
	// Two nodes that agree decide: one wrong or lagging node turns neither a
	// real account off nor a name nobody owns on.
	let yes = 0;
	let no = 0;
	for (const node of nodesFor('hive', network)) {
		try {
			const r = await fetch(node, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ jsonrpc: '2.0', method: 'condenser_api.get_accounts', params: [[name]], id: 1 }),
				signal: AbortSignal.timeout(5000)
			});
			const res = (await r.json())?.result;
			if (Array.isArray(res)) {
				if (res.length > 0) yes++;
				else no++;
				if (yes >= 2) return true;
				if (no >= 2) return false;
			}
		} catch {
			/* next node */
		}
	}
	// No node confirmed it: no fee (a typo name must never be charged).
	return false;
}

class OsaSwapElement extends HTMLElement {
	static observedAttributes = ['fee-account', 'fee-bps', 'fee-label', 'heading', 'tags', 'background', 'theme', 'network'];
	private app: { update(p: object): void; destroy(): void } | null = null;
	private mounting = false;
	/** A fee attribute changed while the app was still loading. */
	private feeChanged = false;
	/** The host app's login, set as properties (see the header). */
	private host: HostLogin = {};

	get aioha() {
		return this.host.aioha ?? null;
	}
	set aioha(v: HostLogin['aioha']) {
		this.host = { ...this.host, aioha: v ?? null };
		this.applyHost();
	}
	get username() {
		return this.host.username ?? null;
	}
	set username(v: string | null | undefined) {
		this.host = { ...this.host, username: v == null ? null : String(v) };
		this.applyHost();
	}
	get onBroadcast() {
		return this.host.onBroadcast ?? null;
	}
	set onBroadcast(fn: HostLogin['onBroadcast']) {
		this.host = { ...this.host, onBroadcast: typeof fn === 'function' ? fn : null };
		this.applyHost();
	}

	private hostQueued = false;
	/** Applied once the app is mounted (start() applies what was set before),
	 *  and once per tick: `el.onBroadcast = f; el.username = 'alice'` is one
	 *  login, not an onBroadcast without its username first. */
	private applyHost() {
		if (!this.app || !appModule || this.hostQueued) return;
		this.hostQueued = true;
		queueMicrotask(() => {
			this.hostQueued = false;
			if (this.app && appModule) void appModule.then((m) => m.applyHostLogin(this.host));
		});
	}

	connectedCallback() {
		// A property set before the element was defined (a classic script runs
		// before the module that defines it, as in 0.0.x's examples) is an own
		// property hiding the setter: hand it to the setter. Covers aioha,
		// username, onBroadcast and <magi-quickswap>'s config, onSuccess...
		const self = this as unknown as Record<string, unknown>;
		for (const k of Object.keys(self)) {
			let proto: object | null = Object.getPrototypeOf(this);
			let desc: PropertyDescriptor | undefined;
			while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, k))) proto = Object.getPrototypeOf(proto);
			if (!desc?.set) continue;
			const v = self[k];
			delete self[k];
			self[k] = v;
		}
		void this.start();
	}

	disconnectedCallback() {
		this.app?.destroy();
		this.app = null;
		if (live === this) live = null;
	}

	attributeChangedCallback(name: string, oldV: string | null, newV: string | null) {
		if (oldV === newV) return;
		if (name === 'network') {
			// One network per page: a card whose attribute no longer says the
			// network the page runs stops (it would sign on the other one).
			const n = networkOf(this);
			if (this.app && (!started || n !== started.network)) {
				console.error(`<${TAG}>: network="${newV}" is not the network this page runs; the widget stops.`);
				this.app.destroy();
				this.app = null;
				if (live === this) live = null;
			} else if (!this.app && !this.mounting && this.isConnected) void this.start();
			return;
		}
		if (!this.app) {
			// Set while the app chunk loads (a framework binding after insert):
			// start() read the fee before this, so it is applied once mounted.
			if (this.mounting && name.startsWith('fee-')) this.feeChanged = true;
			return;
		}
		if (name.startsWith('fee-')) {
			this.remountForFee();
			return;
		}
		this.app.update(this.props());
	}

	private async applyFeeNow() {
		configure(readFee(this));
		const network = networkOf(this);
		const ok =
			widgetConfig.feeBeneficiary && network ? await hiveAccountExists(widgetConfig.feeBeneficiary, network) : true;
		if (!ok) configure({ feeBeneficiary: null, feeBps: 0 });
		const m = await import('$lib/magiTransactions/hive/vscOperations/swap');
		(m as unknown as { __osaApplyFee(): void }).__osaApplyFee();
	}

	/** The fee is read by every quote, card row and signer; remount so nothing
	 *  on screen still shows the old one. start() reads it again and checks the
	 *  account. */
	private remountQueued = false;
	private remountForFee() {
		const busy = whenNoSignature();
		if (busy) {
			// A signature is pending on this card: its receipt must stay on screen.
			// The new fee applies now (what is built next uses it); the card is
			// remounted once the signature settles.
			void this.applyFeeNow();
			if (!this.remountQueued) {
				this.remountQueued = true;
				void busy.then(() => {
					this.remountQueued = false;
					if (this.app) this.remountForFee();
				});
			}
			return;
		}
		configure(readFee(this));
		void import('$lib/magiTransactions/hive/vscOperations/swap').then((m) => {
			(m as unknown as { __osaApplyFee(): void }).__osaApplyFee();
			this.app?.destroy();
			this.app = null;
			void this.start();
		});
	}

	private props() {
		return {
			showHeading: shown(this, 'heading'),
			showTags: shown(this, 'tags'),
			background: shown(this, 'background'),
			theme: themeOf(this)
		};
	}

	private async start() {
		if (this.app || this.mounting) return;
		if (live && live !== this && live.isConnected) {
			console.error(`<${TAG}>: this page already shows an OsaSwap widget; one per page, so this one does not start.`);
			return;
		}
		const network = networkOf(this);
		if (!network) {
			console.error(`<${TAG}>: network="${this.getAttribute('network')}" is not "mainnet" or "testnet"; the widget does not start.`);
			return;
		}
		if (started && started.network !== network) {
			console.error(`<${TAG}>: this page already runs the widget on ${started.network}; one network per page.`);
			return;
		}
		live = this;
		this.mounting = true;
		this.feeChanged = false;
		try {
			if (!started) {
				configure({
					network,
					...readFee(this),
					reownProjectId: this.getAttribute('reown-project-id')?.trim() || null,
					ethRpcUrl: this.getAttribute('eth-rpc-url')?.trim() || null
				});
				started = { network };
			} else {
				configure(readFee(this));
				// The copy's fee is module bindings set when it loaded: apply this
				// card's fee to them, or it signs the earlier card's.
				const m = await import('$lib/magiTransactions/hive/vscOperations/swap');
				(m as unknown as { __osaApplyFee(): void }).__osaApplyFee();
			}
			seedPair(this);
			ensureStylesheet(this);
			const feeCheck = widgetConfig.feeBeneficiary
				? hiveAccountExists(widgetConfig.feeBeneficiary, network)
				: Promise.resolve(true);
			appModule ??= import('./app.svelte');
			const [{ mountWidget }, feeAccountOk] = await Promise.all([appModule, feeCheck]);
			if (!feeAccountOk) {
				console.error(
					`<${TAG}>: fee-account ${widgetConfig.feeBeneficiary} has no Hive account; no fee is charged.`
				);
				configure({ feeBeneficiary: null, feeBps: 0 });
				const m = await import('$lib/magiTransactions/hive/vscOperations/swap');
				(m as unknown as { __osaApplyFee(): void }).__osaApplyFee();
			}
			if (!this.isConnected) return;
			if (networkOf(this) !== network) return; // changed while loading
			// Taken out and put back while loading: another card may have started
			// meanwhile (one per page), and this one is the live one again.
			if (live && live !== this && live.isConnected) return;
			live = this;
			this.app = mountWidget(this, this.props());
			(await appModule).applyHostLogin(this.host);
		} finally {
			this.mounting = false;
		}
		if (this.app && this.feeChanged) this.remountForFee();
	}
}

/** Registers <osaswap-swap> once. `stylesheetHref` is where osaswap-swap.css
 *  is served from (beside the entry script). */
export function defineOsaSwapElement(stylesheetHref: string) {
	defaultStylesheet ||= stylesheetHref;
	if (typeof window !== 'undefined' && !customElements.get(TAG)) {
		customElements.define(TAG, OsaSwapElement);
	}
}

export { OsaSwapElement, widgetConfig };
