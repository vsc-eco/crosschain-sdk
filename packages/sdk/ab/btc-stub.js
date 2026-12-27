// Recording Bitcoin wallet stub, shaped like OKX's window.okxwallet.bitcoin
// (the object Reown's Bitcoin adapter reads). Sends and signs NOTHING: every
// send / sign / push is recorded and refused as a user rejection (4001).
// connect() is gated by a localStorage flag so a fresh page is disconnected.
(() => {
	if (window.__osaBtcStub) return;
	window.__osaBtcStub = true;
	window.__osaRec = window.__osaRec || [];
	const ADDR = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
	const PUB = '02' + '11'.repeat(32);
	const KEY = '__stub_btc_connected';
	const isOn = () => localStorage.getItem(KEY) === '1';
	const listeners = {};
	const rec = (m, args) => window.__osaRec.push({ m, args: JSON.parse(JSON.stringify(args ?? null)), at: Date.now() });
	const refuse = () => {
		const e = new Error('User rejected the request (test stub).');
		e.code = 4001;
		return Promise.reject(e);
	};
	const wallet = {
		isTestStub: true,
		async connect() {
			localStorage.setItem(KEY, '1');
			rec('btc.connect', null);
			return { address: ADDR, publicKey: PUB };
		},
		async requestAccounts() {
			localStorage.setItem(KEY, '1');
			return [ADDR];
		},
		async disconnect() {
			localStorage.removeItem(KEY);
		},
		async getAccounts() {
			return isOn() ? [ADDR] : [];
		},
		async getPublicKey() {
			return PUB;
		},
		async getNetwork() {
			return 'livenet';
		},
		async getBalance() {
			return { confirmed: 0, unconfirmed: 0, total: 0 };
		},
		signMessage(message, type) { rec('btc.signMessage', { message, type }); return refuse(); },
		send(p) { rec('btc.send', p); return refuse(); },
		sendBitcoin(to, sats, opts) { rec('btc.sendBitcoin', { to, sats, opts }); return refuse(); },
		signPsbt(psbt, opts) { rec('btc.signPsbt', { psbt: String(psbt).slice(0, 80), opts }); return refuse(); },
		signPsbts(psbts, opts) { rec('btc.signPsbts', { n: psbts?.length, opts }); return refuse(); },
		pushPsbt(psbt) { rec('btc.pushPsbt', { psbt: String(psbt).slice(0, 80) }); return refuse(); },
		pushTx(tx) { rec('btc.pushTx', { tx: String(tx).slice(0, 80) }); return refuse(); },
		on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return wallet; },
		removeListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); return wallet; },
		removeAllListeners() { for (const k of Object.keys(listeners)) delete listeners[k]; return wallet; }
	};
	window.okxwallet = { bitcoin: wallet, cardano: { icon: '' } };
})();
