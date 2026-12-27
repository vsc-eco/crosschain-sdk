/**
 * @vsc.eco/crosschain-widget/webcomponent: registers <osaswap-swap> and, for
 * pages written against 0.0.x, <magi-quickswap> as the same element.
 * 0.0.x set objects as properties: aioha, username and onBroadcast work as
 * they did (the card signs as the app's user), `config.referral` becomes the
 * fee; pools, prices and keyType are not read (the card reads its own).
 */
import './osaswap-swap.js';

if (typeof window !== 'undefined' && !customElements.get('magi-quickswap')) {
	const Base = customElements.get('osaswap-swap') as CustomElementConstructor;
	class MagiQuickSwapElement extends Base {
		set config(c: { network?: string; referral?: { beneficiary: string; bps: number } | null } | undefined) {
			// Passed as it is: the element refuses a value that is not a network.
			if (c?.network) this.setAttribute('network', c.network);
			if (c?.referral?.beneficiary) this.setAttribute('fee-account', c.referral.beneficiary);
			if (c?.referral?.bps !== undefined) this.setAttribute('fee-bps', String(c.referral.bps));
		}
		set defaultAssetIn(v: string) {
			this.setAttribute('from', String(v).toLowerCase());
		}
		set defaultAssetOut(v: string) {
			this.setAttribute('to', String(v).toLowerCase());
		}
		// One listener each, calling the callback set last (0.0.x replaced it).
		private successFn: ((txId: string) => void) | null = null;
		private errorFn: ((err: Error) => void) | null = null;
		set onSuccess(fn: (txId: string) => void) {
			if (!this.successFn) this.addEventListener('osaswap-submitted', (e) => this.successFn?.((e as CustomEvent).detail?.txId));
			this.successFn = fn;
		}
		set onError(fn: (err: Error) => void) {
			if (!this.errorFn) this.addEventListener('osaswap-error', (e) => this.errorFn?.(new Error((e as CustomEvent).detail?.message)));
			this.errorFn = fn;
		}
	}
	customElements.define('magi-quickswap', MagiQuickSwapElement);
}

export {};
