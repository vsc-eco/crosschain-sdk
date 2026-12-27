/**
 * `$app/environment` for the headless SDK. OsaSwap reads `browser` to decide
 * whether storage (the network setting, the node pick) and the account poll
 * exist. The SDK provides both in Node and in a browser (shims/storage.ts keeps
 * them in memory where there is no localStorage), so it is always true here:
 * with false, the network the integrator set would be ignored in Node.
 */
export const browser = true;
export const dev = false;
export const building = false;
export const version = 'osaswap-sdk';
