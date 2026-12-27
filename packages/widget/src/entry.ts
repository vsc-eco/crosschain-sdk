// dist/osaswap-swap.js: the one script an integrator loads. Its own
// import.meta.url is the dist folder, where osaswap-swap.css sits.
import { defineOsaSwapElement } from './element';

defineOsaSwapElement(new URL('./osaswap-swap.css', import.meta.url).href);

export { OsaSwapElement, defineOsaSwapElement, widgetConfig } from './element';
