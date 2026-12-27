import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OsaSwap, type OsaSwapBroadcast } from '@vsc.eco/crosschain-widget';
import { SNIPPETS } from './snippets';
import { Docs } from './docs';

/**
 * The SDK page: what it is, the card to try with every way of logging in, the
 * code for each way in, and the docs. The live card takes the settings the
 * form shows, and "Your code" is the embed for exactly those settings.
 *
 * One network per page (OsaSwap reads it once), so the network switch reloads
 * the page with ?network=testnet.
 */
const params = new URLSearchParams(window.location.search);
const network: 'mainnet' | 'testnet' = params.get('network') === 'testnet' ? 'testnet' : 'mainnet';
const REPO = 'https://github.com/vsc-eco/crosschain-sdk';

function setNetwork(next: 'mainnet' | 'testnet') {
	if (next === network) return;
	const p = new URLSearchParams(window.location.search);
	if (next === 'testnet') p.set('network', 'testnet');
	else p.delete('network');
	window.location.search = p.toString();
}

const HIVE_NAME = /^[a-z][a-z0-9.-]{2,15}$/;
const cleanName = (s: string) => s.trim().replace(/^@/, '').toLowerCase();

function attr(name: string, value: string | undefined): string {
	return value ? `\n  ${name}="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"` : '';
}

function Code({ code }: { code: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<div className="code">
			<pre>
				<code>{code}</code>
			</pre>
			<button
				className="btn small"
				onClick={() => {
					void navigator.clipboard?.writeText(code);
					setCopied(true);
					setTimeout(() => setCopied(false), 1500);
				}}
			>
				{copied ? 'Copied' : 'Copy'}
			</button>
		</div>
	);
}

// ---- Try it: how the user logs in -------------------------------------------

type Mode = 'connect' | 'aioha' | 'keychain' | 'wif';
const MODES: { id: Mode; label: string }[] = [
	{ id: 'connect', label: "Card's own Connect" },
	{ id: 'aioha', label: 'Aioha (your login)' },
	{ id: 'keychain', label: 'Keychain (onBroadcast)' },
	{ id: 'wif', label: 'Direct signer (WIF)' }
];

type KeychainResponse = { success: boolean; result?: { id?: string }; message?: string };
type HiveKeychain = {
	requestBroadcast(
		account: string,
		ops: unknown[],
		key: 'Active' | 'Posting',
		cb: (r: KeychainResponse) => void
	): void;
};
const keychain = () => (window as unknown as { hive_keychain?: HiveKeychain }).hive_keychain;

type AiohaT = import('@aioha/aioha').Aioha;
type AiohaMod = typeof import('@aioha/aioha');
let aiohaMod: Promise<AiohaMod> | null = null;
let aiohaInstance: AiohaT | null = null;

/** The page's own Aioha, as an app that logs users in would have. */
async function pageAioha(): Promise<{ aioha: AiohaT; mod: AiohaMod }> {
	aiohaMod ??= import('@aioha/aioha');
	const mod = await aiohaMod;
	if (!aiohaInstance) {
		aiohaInstance = mod.initAioha({ hiveauth: { name: 'OsaSwap SDK demo', description: 'Cross-chain swaps' } });
		if (network === 'testnet') aiohaInstance.setChainId('18dcf0a285365fc58b71f18b3d3fec954aa0c141c44e4e5cb4cf777b9eab274e');
	}
	return { aioha: aiohaInstance, mod };
}

const AIOHA_PROVIDERS = [
	['keychain', 'Hive Keychain'],
	['peakvault', 'PeakVault'],
	['hiveauth', 'HiveAuth'],
	['metamasksnap', 'MetaMask Snap'],
	['ledger', 'Ledger']
] as const;

function AiohaLogin({ onChange }: { onChange: (a: AiohaT | null, user: string | null) => void }) {
	const [user, setUser] = useState('');
	const [provider, setProvider] = useState<string>('keychain');
	const [state, setState] = useState<{ user: string | null; busy: boolean; error?: string; hiveauth?: string }>({
		user: null,
		busy: false
	});

	useEffect(() => {
		let live = true;
		let off = () => {};
		void pageAioha().then(({ aioha }) => {
			if (!live) return;
			const sync = () => {
				const u = aioha.isLoggedIn() ? (aioha.getCurrentUser() ?? null) : null;
				setState((s) => ({ ...s, user: u, hiveauth: undefined }));
				onChange(aioha, u);
			};
			sync();
			const events = ['connect', 'account_changed', 'disconnect'] as const;
			for (const e of events) aioha.on(e, sync);
			off = () => {
				for (const e of events) aioha.off(e, sync);
			};
		});
		return () => {
			live = false;
			off();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	async function login() {
		const name = cleanName(user);
		if (!HIVE_NAME.test(name)) return setState((s) => ({ ...s, error: 'Not a Hive account name.' }));
		setState((s) => ({ ...s, busy: true, error: undefined }));
		const { aioha, mod } = await pageAioha();
		const r = await aioha.login(provider as never, name, {
			msg: 'Log in to the OsaSwap SDK demo',
			keyType: mod.KeyTypes.Posting,
			hiveauth: { cbWait: (payload: string) => setState((s) => ({ ...s, hiveauth: payload })) }
		});
		setState((s) => ({ ...s, busy: false, hiveauth: undefined, error: r.success ? undefined : r.error }));
	}

	if (state.user)
		return (
			<>
				<p className="good">Logged in as @{state.user}. The card signs through this Aioha instance.</p>
				<button className="btn small" onClick={() => void pageAioha().then(({ aioha }) => aioha.logout())}>
					Log out
				</button>
			</>
		);
	return (
		<>
			<label htmlFor="aioha-user">Hive username</label>
			<input id="aioha-user" type="text" placeholder="e.g. alice" value={user} onChange={(e) => setUser(e.target.value)} />
			<label htmlFor="aioha-provider">Wallet</label>
			<select id="aioha-provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
				{AIOHA_PROVIDERS.map(([id, label]) => (
					<option key={id} value={id}>
						{label}
					</option>
				))}
			</select>
			<div style={{ marginTop: 10 }}>
				<button className="btn small primary" disabled={state.busy} onClick={() => void login()}>
					{state.busy ? 'Waiting for the wallet...' : 'Log in with Aioha'}
				</button>
			</div>
			{state.hiveauth && (
				<p className="note">
					Open HiveAuth and approve: <a href={`has://auth_req/${state.hiveauth}`}>open in the HiveAuth app</a>
				</p>
			)}
			{state.error && <p className="bad">{state.error}</p>}
		</>
	);
}

/** The value once it has stopped changing for a moment. */
function useSettled<T>(value: T, ms = 700): T {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const t = setTimeout(() => setSettled(value), ms);
		return () => clearTimeout(t);
	}, [value, ms]);
	return settled;
}

// ---- The page ---------------------------------------------------------------

function App() {
	const [theme, setTheme] = useState<'dark' | 'light'>('dark');
	const [mode, setMode] = useState<Mode>('connect');
	const [account, setAccount] = useState('');
	const [bps, setBps] = useState('25');
	const [label, setLabel] = useState('');
	const [heading, setHeading] = useState(false);
	const [tags, setTags] = useState(false);
	const [background, setBackground] = useState(false);
	const [kcUser, setKcUser] = useState('');
	const [wifUser, setWifUser] = useState('');
	const [wif, setWif] = useState('');
	const [aioha, setAioha] = useState<{ a: AiohaT | null; user: string | null }>({ a: null, user: null });
	const [log, setLog] = useState<string[]>([]);
	const [codeTab, setCodeTab] = useState<'html' | 'react'>('html');
	const [integrate, setIntegrate] = useState(SNIPPETS[0].id);
	const [hasKeychain, setHasKeychain] = useState(false);

	useEffect(() => {
		document.documentElement.dataset.theme = theme;
	}, [theme]);
	useEffect(() => {
		// The extension injects itself after load.
		const t = setTimeout(() => setHasKeychain(!!keychain()), 600);
		return () => clearTimeout(t);
	}, []);

	const name = cleanName(account);
	const nameOk = !name || HIVE_NAME.test(name);
	const n = Number(bps);
	const bpsOk = Number.isInteger(n) && n >= 1 && n <= 1000;
	const fee = name && nameOk && bpsOk ? { account: name, bps: n } : null;
	const note = (s: string) => setLog((l) => [s, ...l].slice(0, 6));

	// The host login the card gets in each mode. The names settle first, so the
	// card does not log in as every prefix typed on the way ("lor" is an account).
	const kcName = useSettled(cleanName(kcUser));
	const wifName = useSettled(cleanName(wifUser));
	const keychainBroadcast = useMemo<OsaSwapBroadcast | undefined>(() => {
		if (mode !== 'keychain' || !HIVE_NAME.test(kcName)) return undefined;
		return (ops, keyType) =>
			new Promise((resolve, reject) => {
				const kc = keychain();
				if (!kc) return reject(new Error('Hive Keychain is not installed.'));
				kc.requestBroadcast(kcName, ops, keyType === 'posting' ? 'Posting' : 'Active', (r) =>
					r.success && r.result?.id ? resolve(r.result.id) : reject(new Error(r.message ?? 'Keychain did not sign.'))
				);
			});
	}, [mode, kcName]);
	const wifBroadcast = useMemo<OsaSwapBroadcast | undefined>(() => {
		if (mode !== 'wif' || !HIVE_NAME.test(wifName) || !wif.trim()) return undefined;
		const secret = wif.trim();
		return async (ops) => {
			// A pasted key signs with no popup: sign only the swap the card built
			// (an optional deposit to vsc.gateway, then the vsc.call execute).
			const list = ops as [string, Record<string, unknown>][];
			const call = list.at(-1);
			const body = call?.[0] === 'custom_json' && call[1].id === 'vsc.call' ? JSON.parse(String(call[1].json)) : null;
			const authOk = JSON.stringify(call?.[1].required_auths) === JSON.stringify([wifName]);
			const depositsOk = list.slice(0, -1).every(([k, o]) => k === 'transfer' && o.to === 'vsc.gateway' && o.from === wifName);
			if (!body || body.action !== 'execute' || !authOk || !depositsOk || list.length > 2)
				throw new Error('The demo signs swaps only; this was not one.');
			const { Client, PrivateKey } = await import('@hiveio/dhive');
			const client = new Client(
				network === 'testnet'
					? ['https://testnet.openhive.network']
					: ['https://api.hive.blog', 'https://api.deathwing.me', 'https://techcoderx.com'],
				network === 'testnet'
					? { chainId: '18dcf0a285365fc58b71f18b3d3fec954aa0c141c44e4e5cb4cf777b9eab274e', addressPrefix: 'TST' }
					: undefined
			);
			const r = await client.broadcast.sendOperations(ops as never, PrivateKey.fromString(secret));
			return r.id;
		};
	}, [mode, wifName, wif]);

	const host =
		mode === 'aioha'
			? { aioha: aioha.a }
			: mode === 'keychain'
				? { username: keychainBroadcast ? kcName : undefined, onBroadcast: keychainBroadcast }
				: mode === 'wif'
					? { username: wifBroadcast ? wifName : undefined, onBroadcast: wifBroadcast }
					: {};

	const htmlCode = useMemo(() => {
		const tag =
			'<script type="module" src="/osaswap/osaswap-swap.js"></script>\n\n<osaswap-swap' +
			attr('fee-account', fee?.account) +
			attr('fee-bps', fee ? String(fee.bps) : undefined) +
			attr('fee-label', fee ? label.trim() : undefined) +
			attr('network', network === 'testnet' ? 'testnet' : undefined) +
			attr('theme', theme === 'light' ? 'light' : undefined) +
			attr('heading', heading ? 'on' : undefined) +
			attr('tags', tags ? 'on' : undefined) +
			attr('background', background ? 'on' : undefined) +
			(fee || network === 'testnet' || theme === 'light' || heading || tags || background ? '\n' : '') +
			'></osaswap-swap>';
		const login =
			mode === 'aioha'
				? "\n\n<script type=\"module\">\n  // yourAioha: your app's Aioha instance, user logged in\n  document.querySelector('osaswap-swap').aioha = yourAioha;\n</script>"
				: mode === 'keychain' || mode === 'wif'
					? `\n\n<script type="module">\n  const el = document.querySelector('osaswap-swap');\n  el.username = '${(mode === 'keychain' ? kcName : wifName) || 'alice'}';\n  el.onBroadcast = async (ops, keyType) => {\n    // sign and broadcast ops with ${mode === 'keychain' ? 'Keychain (see Integrate)' : 'your signer'}; return the tx id\n  };\n</script>`
					: '';
		return tag + login;
	}, [fee?.account, fee?.bps, label, theme, heading, tags, background, mode, kcName, wifName]);

	const reactCode = useMemo(() => {
		const props: string[] = [];
		if (fee) props.push(`feeAccount="${fee.account}"`, `feeBps={${fee.bps}}`);
		if (fee && label.trim()) props.push(`feeLabel="${label.trim().replace(/"/g, '&quot;')}"`);
		if (network === 'testnet') props.push('network="testnet"');
		if (theme === 'light') props.push('theme="light"');
		if (heading) props.push('heading');
		if (tags) props.push('tags');
		if (background) props.push('background');
		if (mode === 'aioha') props.push('aioha={aioha}');
		if (mode === 'keychain' || mode === 'wif')
			props.push(`username="${(mode === 'keychain' ? kcName : wifName) || 'alice'}"`, 'onBroadcast={signAndSend}');
		props.push('onSubmitted={(txId) => console.log(txId)}');
		return (
			"import { OsaSwap } from '@vsc.eco/crosschain-widget';\n\n<OsaSwap\n" +
			props.map((p) => `  ${p}`).join('\n') +
			'\n/>'
		);
	}, [fee?.account, fee?.bps, label, theme, heading, tags, background, mode, kcName, wifName]);

	const snippet = SNIPPETS.find((s) => s.id === integrate) ?? SNIPPETS[0];

	return (
		<>
			<header className="hero wrap">
				<div className="kicker">Magi cross-chain swaps</div>
				<h1>OsaSwap SDK</h1>
				<p>
					osaswap.com&apos;s swap for your app: HIVE, HBD, BTC, ETH, USDC and every Magi token, across Hive, Magi,
					Bitcoin and Ethereum. Drop it into Keychain, PeakD, Ecency or any Hive app, with your own fee.
				</p>
				<a className="btn primary" href="#try">
					Try it ↓
				</a>
				<a className="btn" href="#docs">
					Read the docs
				</a>
			</header>

			<section className="wrap">
				<h2>Features</h2>
				<div className="features">
					<div className="card">
						<h3>Every OsaSwap route</h3>
						<p>
							Pay with HIVE or HBD from a Hive wallet, any Magi balance, BTC from any Bitcoin wallet, or ETH and USDC
							from Ethereum. Paid out on Hive, Magi, Bitcoin or Ethereum. Same quotes and checks as osaswap.com.
						</p>
					</div>
					<div className="card">
						<h3>New tokens on their own</h3>
						<p>
							Magi tokens are read live from the token registry and the router&apos;s pools. A token listed on Magi
							today is in your card today, without a release.
						</p>
					</div>
					<div className="card">
						<h3>Your fee, no code</h3>
						<p>
							Two attributes: <code>fee-account</code> and <code>fee-bps</code> (up to 10%). Charged on every swap and
							paid to your account by the router, on Magi, in HBD.
						</p>
					</div>
					<div className="card">
						<h3>Your login or ours</h3>
						<p>
							The card connects Hive, Ethereum and Bitcoin wallets itself, or signs with your app&apos;s login: an Aioha
							instance or any signer through <code>onBroadcast</code>.
						</p>
					</div>
					<div className="card">
						<h3>Just the window, dark or light</h3>
						<p>
							OsaSwap&apos;s own card in its dark or light theme, nothing around it. Your page&apos;s styles do not
							leak in. Or go headless with the SDK.
						</p>
					</div>
				</div>
			</section>

			<section className="wrap" id="try">
				<h2 className="center">Try it</h2>
				<div className="tabs centered" role="tablist" aria-label="How the user logs in">
					{MODES.map((m) => (
						<button key={m.id} role="tab" aria-selected={mode === m.id} onClick={() => setMode(m.id)}>
							{m.label}
						</button>
					))}
				</div>
				<div className="try">
					<div>
						<div className="panel">
							{mode === 'connect' && (
								<>
									<h3>The card connects the wallet</h3>
									<p className="note">
										No code: users connect in the card with Hive Keychain, HiveAuth, PeakVault, Ledger or MetaMask
										Snap, or an Ethereum or Bitcoin wallet (Reown). Their account shows above the card with Switch
										user and Log out, as on osaswap.com.
									</p>
								</>
							)}
							{mode === 'aioha' && (
								<>
									<h3>Your app&apos;s Aioha login</h3>
									<p className="note" style={{ marginBottom: 6 }}>
										This page logs in with its own Aioha instance, as your app would, and hands it to the card.
									</p>
									<AiohaLogin onChange={(a, user) => setAioha({ a, user })} />
								</>
							)}
							{mode === 'keychain' && (
								<>
									<div className="warn">
										<b>No Aioha, no key in the page.</b> The card hands the finished operations to{' '}
										<code>onBroadcast</code>, which asks Hive Keychain to sign them. You confirm each swap in the
										Keychain popup.
									</div>
									{!hasKeychain && (
										<p className="bad">
											Keychain extension not detected.{' '}
											<a href="https://hive-keychain.com" target="_blank" rel="noreferrer">
												Install it
											</a>{' '}
											and reload.
										</p>
									)}
									<label htmlFor="kc-user">Hive username</label>
									<input id="kc-user" type="text" placeholder="e.g. alice" value={kcUser} onChange={(e) => setKcUser(e.target.value)} />
									{kcName && !HIVE_NAME.test(kcName) && <p className="bad">Not a Hive account name.</p>}
								</>
							)}
							{mode === 'wif' && (
								<>
									<div className="warn">
										<b>Testing only.</b> The key stays in this tab&apos;s memory and goes straight to @hiveio/dhive to
										sign; it is never stored or sent anywhere else. Never paste the active key of an account that
										holds real funds into any web page. Close the tab when done.
									</div>
									<label htmlFor="wif-user">Hive username</label>
									<input id="wif-user" type="text" placeholder="e.g. alice" value={wifUser} onChange={(e) => setWifUser(e.target.value)} />
									<label htmlFor="wif-key">Active WIF</label>
									<input
										id="wif-key"
										type="password"
										autoComplete="off"
										placeholder="5K..."
										value={wif}
										onChange={(e) => setWif(e.target.value)}
									/>
								</>
							)}
						</div>

						<div className="panel">
							<h3>Look</h3>
							<div className="seg" role="group" aria-label="Theme">
								{(['dark', 'light'] as const).map((t) => (
									<button key={t} aria-pressed={theme === t} onClick={() => setTheme(t)}>
										{t === 'dark' ? 'Dark' : 'Light'}
									</button>
								))}
							</div>
							<label className="check">
								<input type="checkbox" checked={heading} onChange={(e) => setHeading(e.target.checked)} /> osaswap.com
								heading above the card
							</label>
							<label className="check">
								<input type="checkbox" checked={tags} onChange={(e) => setTags(e.target.checked)} /> Tags under the card
							</label>
							<label className="check">
								<input type="checkbox" checked={background} onChange={(e) => setBackground(e.target.checked)} />{' '}
								osaswap.com&apos;s page background
							</label>
							<p className="note">Off by default: the widget is the swap window alone.</p>
						</div>

						<div className="panel">
							<h3>Your fee</h3>
							<label htmlFor="acct">Hive account that receives it</label>
							<input id="acct" type="text" placeholder="yourapp" value={account} onChange={(e) => setAccount(e.target.value)} />
							{!nameOk && <p className="bad">Not a Hive account name.</p>}
							<label htmlFor="bps">Basis points (25 = 0.25%, at most 1000)</label>
							<input id="bps" type="number" min={1} max={1000} step={1} value={bps} onChange={(e) => setBps(e.target.value)} />
							{!bpsOk && <p className="bad">A whole number from 1 to 1000.</p>}
							<label htmlFor="label">Its name on the card (optional)</label>
							<input id="label" type="text" placeholder="App fee" value={label} onChange={(e) => setLabel(e.target.value)} />
							<p className="note">
								On every swap, as OsaSwap charges its own. The account must exist
								{network === 'testnet' ? ' on the Hive testnet' : ''}, or nothing is charged.
							</p>
						</div>

						<div className="panel">
							<h3>Network</h3>
							<div className="seg" role="group" aria-label="Network">
								{(['mainnet', 'testnet'] as const).map((v) => (
									<button key={v} aria-pressed={network === v} onClick={() => setNetwork(v)}>
										{v === 'mainnet' ? 'Mainnet' : 'Testnet'}
									</button>
								))}
							</div>
							<p className="note">One network per page: switching reloads it.</p>
						</div>
					</div>

					<div>
						<div className="stage">
							<OsaSwap
								network={network}
								theme={theme}
								feeAccount={fee?.account}
								feeBps={fee?.bps}
								feeLabel={fee && label.trim() ? label.trim() : undefined}
								heading={heading}
								tags={tags}
								background={background}
								{...host}
								onSubmitted={(txId) => note(`Sent: ${txId}`)}
								onError={(m) => note(`Error: ${m}`)}
								onDepositAddress={(a) => note(`Bitcoin address: ${a}`)}
							/>
							<p className="stage-label">The widget</p>
						</div>
						{network === 'mainnet' && <p className="mainnet">This is mainnet. Swaps are real transactions.</p>}
						{log.length > 0 && (
							<div className="log" aria-label="Events">
								{log.map((l, i) => (
									<div key={i}>
										<code>{l}</code>
									</div>
								))}
							</div>
						)}
						<div className="panel" style={{ marginTop: 16 }}>
							<h3>Your code, for these settings</h3>
							<div className="tabs" role="tablist" aria-label="Code">
								<button role="tab" aria-selected={codeTab === 'html'} onClick={() => setCodeTab('html')}>
									HTML
								</button>
								<button role="tab" aria-selected={codeTab === 'react'} onClick={() => setCodeTab('react')}>
									React
								</button>
							</div>
							<Code code={codeTab === 'html' ? htmlCode : reactCode} />
						</div>
					</div>
				</div>
			</section>

			<section className="wrap" id="integrate">
				<h2>Integrate</h2>
				<div className="tabs" role="tablist" aria-label="Integrations">
					{SNIPPETS.map((s) => (
						<button key={s.id} role="tab" aria-selected={integrate === s.id} onClick={() => setIntegrate(s.id)}>
							{s.tab}
						</button>
					))}
				</div>
				<p className="blurb">{snippet.blurb}</p>
				<Code code={snippet.code} />
			</section>

			<Docs repo={REPO} />

			<footer>
				<div className="wrap">
					<a href="https://osaswap.com" target="_blank" rel="noreferrer">
						OsaSwap
					</a>
					<a href={REPO} target="_blank" rel="noreferrer">
						Source on GitHub
					</a>
					<a href="https://www.npmjs.com/package/@vsc.eco/crosschain-widget" target="_blank" rel="noreferrer">
						Widget on npm
					</a>
					<a href="https://www.npmjs.com/package/@vsc.eco/crosschain-sdk" target="_blank" rel="noreferrer">
						SDK on npm
					</a>
					<a href="#integrate">Integrate</a>
					<p>Built from OsaSwap&apos;s own code. Runs on Magi.</p>
				</div>
			</footer>
		</>
	);
}

createRoot(document.getElementById('root')!).render(
	<React.StrictMode>
		<App />
	</React.StrictMode>
);
