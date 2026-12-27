/**
 * `@sveltejs/kit` for the one OsaSwap module that imports it: the (authed)
 * layout's load(), which throws `redirect(307, '/')` to send a logged-out
 * visitor of a guarded page to the front door. The swap ('/') is a public
 * route, so in the widget that branch never runs; if it ever did, the throw
 * stops the load and the widget stays as it is.
 */
export class Redirect {
	constructor(
		public status: number,
		public location: string
	) {}
}

export function redirect(status: number, location: string | URL): never {
	throw new Redirect(status, String(location));
}
