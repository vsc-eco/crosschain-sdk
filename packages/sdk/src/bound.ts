/**
 * `p`, or the error `onTimeout` returns once `ms` have passed. The timer is
 * cleared as soon as `p` settles: a timer left behind kept a Node process
 * alive up to `ms` after the call, and ran `onTimeout` after a check that had
 * already answered.
 */
export async function bounded<T>(p: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			p,
			new Promise<never>((_, no) => {
				timer = setTimeout(() => no(onTimeout()), ms);
			})
		]);
	} finally {
		clearTimeout(timer);
	}
}
