/** Signatures the host signer is waiting for. A fee change waits for them
 *  before it remounts the card, as the remount would drop the card that shows
 *  their receipt. */
let n = 0;
let done: () => void = () => {};
let idle: Promise<void> = Promise.resolve();
export function signStarted(): void {
	if (n++ === 0) idle = new Promise((r) => (done = r));
}
export function signEnded(): void {
	if (n > 0 && --n === 0) done();
}
export function whenNoSignature(): Promise<void> | null {
	return n > 0 ? idle : null;
}
