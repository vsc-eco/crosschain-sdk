// Recording Hive Keychain stub. Signs nothing, broadcasts nothing.
// Login (signBuffer) answers success so the app logs in; every broadcast
// request is RECORDED and answered "user_cancel", so no transaction ever
// leaves the browser.
(() => {
	if (window.__osaRec) return;
	window.__osaRec = [];
	const rec = (m, args) => {
		window.__osaRec.push({ m, args: JSON.parse(JSON.stringify(args)), at: Date.now() });
	};
	const cancel = (cb) =>
		setTimeout(
			() => cb && cb({ success: false, error: 'user_cancel', message: 'Request was canceled by the user (test stub).' }),
			50
		);
	window.hive_keychain = {
		current_rpc: 'https://api.hive.blog',
		requestHandshake(cb) {
			cb && cb();
		},
		requestSignBuffer(user, msg, key, cb) {
			rec('signBuffer', { user, msg, key });
			setTimeout(
				() =>
					cb({
						success: true,
						result: '20' + '11'.repeat(64),
						publicKey: 'STM6ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ',
						message: 'Message signed (test stub)',
						data: { username: user, message: msg, method: key }
					}),
				50
			);
		},
		requestVerifyKey(user, msg, key, cb) {
			rec('verifyKey', { user, msg, key });
			cancel(cb);
		},
		requestBroadcast(user, ops, key, cb) {
			rec('broadcast', { user, ops, key });
			cancel(cb);
		},
		requestSignTx(user, tx, key, cb) {
			rec('signTx', { user, tx, key });
			cancel(cb);
		},
		requestCustomJson(user, id, key, json, display, cb) {
			rec('customJson', { user, id, key, json, display });
			cancel(cb);
		},
		requestTransfer(user, to, amount, memo, currency, cb) {
			rec('transfer', { user, to, amount, memo, currency });
			cancel(cb);
		}
	};
})();
