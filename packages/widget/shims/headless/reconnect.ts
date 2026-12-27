/** `$lib/auth/reown/reconnect` for the headless SDK: there is no wallet session
 *  to restore (OsaSwap's reconnects a Reown wallet login). */
export const ensureWalletConnection = async (): Promise<boolean> => false;
