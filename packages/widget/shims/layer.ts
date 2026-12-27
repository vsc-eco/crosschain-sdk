/** The widget's portal layer: one per page, on <body>, with the root classes
 *  so OsaSwap's scoped global styles and theme variables reach portalled UI. */
export const ROOT_CLASS = 'osaswap-widget';
let layer: HTMLElement | null = null;
let themeClasses = 'dark-theme';

export function setLayerTheme(classes: string): void {
	themeClasses = classes;
	if (layer) layer.className = `${ROOT_CLASS} osa-layer ${themeClasses}`;
}

export function portalLayer(): HTMLElement {
	if (layer && layer.isConnected) return layer;
	layer = document.createElement('div');
	layer.className = `${ROOT_CLASS} osa-layer ${themeClasses}`;
	layer.setAttribute('data-osaswap-layer', '');
	// The browser's top layer: no page element draws over the Review,
	// whatever its z-index (a chat bubble, a cookie banner, a cover).
	const topLayer = typeof layer.showPopover === 'function';
	if (topLayer) layer.popover = 'manual';
	document.body.appendChild(layer);
	if (topLayer) layer.showPopover();
	return layer;
}
