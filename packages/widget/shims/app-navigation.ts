/**
 * `$app/navigation` for the widget. The swap screen navigates in two places:
 * Back on its first step ('/', the swap screen itself) and Done after the
 * receipt ('/transactions'). The widget IS the swap screen, so '/' stays put;
 * any other OsaSwap page opens on osaswap.com in a new tab, never in the
 * integrator's page.
 */
import { widgetConfig } from './config';

export async function goto(url: string | URL): Promise<void> {
	const href = typeof url === 'string' ? url : url.href;
	if (href === '/' || href === '' || href.startsWith('/?')) return;
	if (typeof window === 'undefined') return;
	const target = href.startsWith('/') ? `${widgetConfig.osaswapOrigin}${href}` : href;
	window.open(target, '_blank', 'noopener,noreferrer');
}
export async function invalidate(): Promise<void> {}
export async function invalidateAll(): Promise<void> {}
export function afterNavigate(): void {}
export function beforeNavigate(): void {}
export function onNavigate(): void {}
export function pushState(): void {}
export function replaceState(): void {}
export async function preloadData(): Promise<void> {}
export async function preloadCode(): Promise<void> {}
