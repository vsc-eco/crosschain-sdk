/**
 * Loaded only after the element has configured the shims (network, fee,
 * Reown project): the copied OsaSwap modules read those when they are first
 * evaluated, so nothing here may be imported before configure() ran.
 */
import { mount, unmount } from 'svelte';
import './styles';
import Widget from './Widget.svelte';
import { setLayerTheme } from '../shims/layer';
import { page } from '../shims/app-state';
// OsaSwap's own load() for the swap route's layout. SvelteKit runs it before
// the layout renders: on a reload it marks a Reown (EVM/BTC) session pending
// and starts AppKit, which reconnects it silently. For the public route '/'
// everything it does runs synchronously, before its first await.
import { load as authedLayoutLoad } from '$routes/(authed)/+layout';
export { applyHostLogin } from './hostLogin';

export type WidgetTheme = 'dark' | 'light';

export interface WidgetProps {
	showHeading: boolean;
	showTags: boolean;
	background: boolean;
	theme: WidgetTheme;
}

/** OsaSwap's own classes for the theme: the old palette's (colors.scss) and
 *  the redesign's (redesign.scss .alt-light), as osaswap.com sets them. */
export const layerClasses = (t: WidgetTheme) => (t === 'light' ? 'light-theme alt-light' : 'dark-theme');

export function mountWidget(target: HTMLElement, initial: WidgetProps) {
	setLayerTheme(layerClasses(initial.theme));
	void (authedLayoutLoad as (e: { url: URL }) => Promise<unknown>)({ url: page.url }).catch(
		() => undefined
	);
	const props = $state({ host: target, ...initial });
	const app = mount(Widget, { target, props });
	return {
		update(next: Partial<WidgetProps>) {
			Object.assign(props, next);
			if (next.theme) setLayerTheme(layerClasses(next.theme));
		},
		destroy() {
			void unmount(app);
		}
	};
}
