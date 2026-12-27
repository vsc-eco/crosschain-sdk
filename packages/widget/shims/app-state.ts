/**
 * `$app/state` for the widget. The swap screen reads `page.url.searchParams`
 * for what to open on (`coin`, a recipient); the widget's attributes put the
 * same parameters here, so it opens exactly as osaswap.com would on that URL.
 */
import { widgetConfig } from './config';

export const page = {
	get url(): URL {
		const u = new URL(`${widgetConfig.osaswapOrigin}/`);
		widgetConfig.startParams.forEach((v, k) => u.searchParams.set(k, v));
		return u;
	},
	params: {} as Record<string, string>,
	route: { id: '/' as string | null },
	data: {} as Record<string, unknown>,
	status: 200,
	error: null,
	state: {} as Record<string, unknown>,
	form: undefined
};
export const navigating = { from: null, to: null, type: null };
export const updated = { current: false, check: async () => false };
