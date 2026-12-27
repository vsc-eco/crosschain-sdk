/**
 * `@zag-js/svelte` with one change: `portal` mounts into the widget's own
 * layer instead of the host page's <body>. OsaSwap's dialogs (Review, the
 * wallet picker) portal out of the card; on the site that lands in its own
 * body, under its own styles. In an embed the body is the integrator's, where
 * none of OsaSwap's styles or theme variables apply, so the dialog would draw
 * unstyled. The layer is a body child carrying the widget's root classes.
 */
export * from '@zag-js/svelte';
import { portalLayer } from './layer';

export function portal(node: HTMLElement, props: { disabled?: boolean; container?: HTMLElement } = {}) {
	function update(p: typeof props = {}) {
		if (p.disabled) return;
		const mountNode = p.container ?? portalLayer();
		if (node.parentNode === mountNode) return;
		mountNode.appendChild(node);
	}
	update(props);
	return { destroy: () => node.remove(), update };
}
