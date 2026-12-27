/** `$app/environment` for the widget: always a browser, never SvelteKit dev. */
export const browser = typeof window !== 'undefined';
export const dev = false;
export const building = false;
export const version = 'osaswap-widget';
