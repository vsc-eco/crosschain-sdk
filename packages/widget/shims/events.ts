/**
 * Events from the swap to the page that embeds it. OsaSwap shows these on
 * its own screen; the widget also tells the host element, so an integrator
 * can react without reading the UI:
 *
 *   osaswap-submitted  { txId }     a swap was signed and sent (the id the
 *                                   receipt shows)
 *   osaswap-error      { message }  a send failed (the message the card shows)
 *   osaswap-deposit-address { address }  a swap paid with Bitcoin: the address
 *                                   the user was given to send the BTC to (no
 *                                   txId follows unless a BTC wallet sent it)
 *
 * They bubble and cross shadow roots. The host comes from Svelte context, so
 * two widgets on one page each hear only their own.
 */
import { getContext, setContext } from 'svelte';

const KEY = Symbol.for('osaswap-host');

export function provideHost(el: HTMLElement): void {
	setContext(KEY, el);
}

export type HostEventName = 'submitted' | 'error' | 'deposit-address';

export function hostEmitter(): (name: HostEventName, detail: Record<string, unknown>) => void {
	const el = getContext<HTMLElement | undefined>(KEY);
	return (name, detail) => {
		el?.dispatchEvent(new CustomEvent(`osaswap-${name}`, { detail, bubbles: true, composed: true }));
	};
}
