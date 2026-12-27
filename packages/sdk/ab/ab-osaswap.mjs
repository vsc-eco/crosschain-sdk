/**
 * The SDK against osaswap.com, path by path (the "second OsaSwap" check).
 *
 * For each case the site runs in a fresh headless Chrome context with a
 * RECORDING wallet stub (keychain-stub.js for a Hive login, btc-stub.js for a
 * Bitcoin wallet): it signs nothing, sends nothing, and answers every request
 * to sign with a refusal. What osaswap.com asked the wallet to sign, the
 * instruction it sent the mapping bot, the deposit address it showed, or the
 * reason it held the swap, is then compared with what the SDK builds for the
 * same inputs, seconds later. Nothing is signed or broadcast on either side.
 *
 *   AB_USER=<hive account> [CHROME=/path/to/chrome] [PLAYWRIGHT=<dir with node_modules/playwright>] \
 *     node ab/ab-osaswap.mjs ab/cases.json [case,case,...]
 *
 * AB_USER needs HIVE and HBD on Hive and some HIVE/HBD on Magi for the Magi
 * cases, and for the m cases (paid from Magi) a little BTC, USDC, 3SP,
 * LASSECASH and STARPRO on Magi; without them those compare as balance
 * refusals (balances decide some refusals). A case that sells or settles a
 * coin on Magi sets "advanced": true, as a user must: with Advanced off the card
 * moves such a pair off Magi (OsaSwap's FX-6). ETH paid from Magi is not in
 * cases.json (the test account holds none); run it with an account that has
 * some, e.g. a one-case file with "advanced": true and sel fromCoin eth,
 * fromNetwork magi. Run `pnpm build` first: it tests dist/.
 * Mainnet only. Results go to <cases>.out.json.
 *
 * AB_WIDGET=<url> drives the widget instead of osaswap.com: a page with
 * <osaswap-swap fee-account="altera.app" fee-bps="25"> on it, served from
 * packages/widget (test-page/osa.html is one). Then the widget is compared
 * with the SDK, path by path, the same way.
 *
 * AB_SITE=<url> drives another build of the site instead of osaswap.com: an
 * altera-app branch served locally (`pnpm build`, then `node build`), to check
 * a fix before it is merged. The build compared is printed first and saved
 * with the results: the site's /api/version (its commit), or, for the widget,
 * the OsaSwap commit its copy was synced from.
 *
 * Expected, and reported as SAME with a note: rc_limit within 50 of the site's
 * (RC regrows between the two runs) and numbers in a refusal (live RC).
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const require = createRequire(process.env.PLAYWRIGHT ? `${process.env.PLAYWRIGHT.replace(/\/$/, '')}/` : import.meta.url);
const { chromium } = require('playwright');
const { createMagi } = await import('../dist/index.js');

const USER = process.env.AB_USER;
if (!USER || !process.argv[2]) {
	console.error('usage: AB_USER=<hive account> node ab/ab-osaswap.mjs <cases.json> [case,...]');
	process.exit(2);
}
const STUB = readFileSync(here('./keychain-stub.js'), 'utf8');
const BTC_STUB = readFileSync(here('./btc-stub.js'), 'utf8');
/** The address btc-stub.js connects with; osaswap.com sends it as the fallback refund. */
const STUB_BTC_WALLET = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
// osaswap.com, or the widget on a local page (its storage keys are prefixed).
const TARGET = process.env.AB_WIDGET || process.env.AB_SITE || 'https://osaswap.com/';
const PREFIX = process.env.AB_WIDGET ? 'osaswap-widget:' : '';
const NET = { hive_mainnet: 'hive', magi: 'magi', btc_mainnet: 'btc', eth_mainnet: 'eth' };
const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const only = process.argv[3] ? new Set(process.argv[3].split(',')) : null;
// OsaSwap's own fee, so the site's operations and the SDK's carry the same one.
const magi = createMagi({ network: 'mainnet', fee: { account: 'altera.app', bps: 25 } });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const results = [];

async function site(C) {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
	await ctx.addInitScript(C.btc ? BTC_STUB : STUB);
	const page = await ctx.newPage();
	const instr = [];
	page.on('request', (r) => {
		const b = r.postData() || '';
		if (b.includes('"instruction"')) instr.push(b);
	});
	try {
		await page.goto(TARGET);
		await page.evaluate(([pre, sel, adv]) => {
			localStorage.setItem(pre + 'altera-swap-selection-page', JSON.stringify(sel));
			localStorage.setItem(pre + 'altera-swap-advanced', adv ? 'true' : 'false');
		}, [PREFIX, C.sel, !!C.advanced]);
		await page.reload();
		await page.waitForTimeout(6000);
		const connect = page.getByRole('button', { name: 'Connect wallet' }).first();
		if (C.btc && (await connect.isVisible().catch(() => false))) {
			await connect.click();
			await page.waitForTimeout(800);
			await page.locator('.login-option.btc button').first().click();
			await page.waitForTimeout(3000);
			await page.locator('wui-list-wallet[name="OKX Wallet"]').first().click();
			await page.waitForTimeout(7000);
		} else if (await connect.isVisible().catch(() => false)) {
			await connect.click();
			await page.getByRole('button', { name: 'Hive Login' }).click();
			await page.getByRole('textbox', { name: 'Username:' }).fill(USER);
			await page.getByRole('button', { name: 'Login', exact: true }).click();
			await page.waitForTimeout(6000);
		}
		const region = page.getByRole('region', { name: 'Swap' });
		for (const [i, pick] of [[0, C.pickFrom], [1, C.pickTo]]) {
			if (!pick) continue;
			const coinBtns = region.locator('button').filter({ hasText: /^\s*(HIVE|HBD|BTC|ETH|USDC|[A-Z0-9]{2,12})\s*$/ });
			await coinBtns.nth(i).click();
			await page.waitForTimeout(1500);
			await page.getByRole('dialog').last().getByText(pick, { exact: true }).first().click();
			await page.waitForTimeout(2500);
		}
		// The card re-resolves the payout network when a login lands, so the
		// stored selection alone does not set it: click the switches.
		const LABEL = { hive_mainnet: 'Hive', magi: 'Magi', btc_mainnet: 'Bitcoin', eth_mainnet: 'Ethereum' };
		for (const [side, net] of [['Sell', C.fromNet ?? LABEL[C.sel.fromNetwork]], ['Buy', C.toNet ?? LABEL[C.sel.toNetwork]]]) {
			const btn = region.getByRole('button', { name: `${side} on ${net}`, exact: true });
			if (!(await btn.count())) continue;
			if ((await btn.getAttribute('aria-pressed')) !== 'true') {
				await btn.click();
				await page.waitForTimeout(2000);
			}
		}
		const nets = await region.locator('[aria-pressed="true"]').allInnerTexts();
		await region.getByRole('spinbutton').first().fill(C.amount);
		if (C.to !== undefined) {
			const box = page.getByLabel('Recipient address').first();
			await box.fill(C.to);
			await box.blur();
		}
		await page.waitForTimeout(7000);
		const n0 = await page.evaluate(() => window.__osaRec.length);
		const card = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
		const review = page.getByRole('button', { name: 'Review Swap' });
		if (!(await review.isEnabled().catch(() => false))) return { blocked: 'card', card, nets };
		await review.click();
		await page.waitForTimeout(3500);
		const swapBtn = page.getByRole('dialog').last().getByRole('button', { name: 'Swap', exact: true });
		if (!(await swapBtn.isEnabled().catch(() => false))) {
			const dlg = (await page.getByRole('dialog').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
			return { blocked: 'review', card: dlg, nets };
		}
		await swapBtn.click();
		let rec = [];
		let body = '';
		for (let i = 0; i < 80; i++) {
			await page.waitForTimeout(250);
			rec = await page.evaluate((n0) => window.__osaRec.slice(n0), n0);
			body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
			if (rec.some((r) => r.m === 'broadcast')) break;
			if (C.btc && instr.length) break;
			if (i > 20 && /(Error|error|failed|cannot|Could not)/.test(body.slice(-800)) && !rec.length) break;
		}
		const b = rec.find((r) => r.m === 'broadcast');
		let addr;
		if (C.btc) {
			await page.waitForTimeout(6000);
			const vals = await page.getByRole('dialog').last().locator('input, textarea').evaluateAll((els) => els.map((e) => e.value));
			const WALLET = STUB_BTC_WALLET;
			const dlgText = await page.getByRole('dialog').last().innerText().catch(() => '');
			addr = vals.find((v) => /^bc1q[0-9a-z]{38,62}$/.test(v) && v !== WALLET) ??
				[...dlgText.matchAll(/\b(bc1q[0-9a-z]{38,62})\b/g)].map((m) => m[1]).find((v) => v !== WALLET);
		}
		const instruction = instr.map((x) => { try { return JSON.parse(x).instruction; } catch { return x; } });
		return { ops: b ? b.args.ops : null, key: b ? b.args.key : null, address: addr, instruction, nets, tail: body.slice(-500) };
	} finally {
		await ctx.close();
	}
}

function sdkReq(C) {
	return {
		username: USER,
		from: { asset: C.pickFrom ? C.pickFrom.toLowerCase() : C.sel.fromCoin, network: C.pickFrom === 'BTC' ? 'btc' : NET[C.sel.fromNetwork] },
		to: { asset: C.pickTo ? C.pickTo.toLowerCase() : C.sel.toCoin, network: C.pickTo ? 'magi' : NET[C.sel.toNetwork] },
		amount: C.amount,
		...(C.to !== undefined ? { recipient: C.to } : {})
	};
}

async function sdk(C) {
	const req = sdkReq(C);
	try {
		if (C.btc) {
			// The site's Bitcoin login (the stub's wallet) goes along as the
			// fallback refund; the SDK gets the same address as refundTo.
			const r = await magi.btcSwapAddress({ to: req.to, amount: req.amount, recipient: req.recipient, refundTo: STUB_BTC_WALLET });
			return { address: r.address, instruction: r.instruction };
		}
		const why = await magi.check(req);
		if (why) return { refused: why };
		const r = await magi.buildSwap(req);
		return { ops: r.ops, key: r.keyType };
	} catch (e) {
		return { refused: e.message };
	}
}

/**
 * Does the site's text carry the SDK's reason? Exact first. Then two known
 * framings of the same OsaSwap text: the slip-fee guard is "Swap blocked to
 * protect you." in Review and "Swap cancelled to protect you:" from send()
 * (swapFeeGuardReason vs swapFeeGuardMessage); and numbers that move between
 * the two runs (the account's live RC).
 */
function refusal(siteText, sdkText) {
	if (siteText.includes(sdkText)) return 'SAME REFUSAL';
	const guard = (t) => t.replace(/Swap (cancelled|blocked) to protect you[.:]\s*(\?\s*)?/i, '').toLowerCase();
	if (guard(siteText).includes(guard(sdkText))) return "SAME REFUSAL (the guard's Review vs send() framing)";
	const digits = (t) => t.replace(/[\d,.]+/g, '#');
	if (digits(siteText).includes(digits(sdkText))) return 'SAME REFUSAL (numbers differ: live values)';
	return 'REFUSAL TEXT DIFFERS';
}

/** One attempt, at most 3 minutes (page.evaluate has no timeout of its own, so
 *  a page that stops answering would otherwise hold the run for good). */
function attempt(C) {
	let timer;
	return Promise.race([
		site(C),
		new Promise((_, reject) => {
			timer = setTimeout(() => reject(new Error('the page did not finish in 3 minutes')), 180_000);
		})
	]).finally(() => clearTimeout(timer));
}

/** A page that fails (a network blip, a hang) is tried once more; a second
 *  failure is recorded for that path and the run goes on. */
async function siteOnce(C) {
	try {
		return await attempt(C);
	} catch {
		try {
			return await attempt(C);
		} catch (e) {
			return { error: String(e?.message ?? e).split('\n')[0] };
		}
	}
}

// Which build the results are about.
const BUILD = process.env.AB_WIDGET
	? { osaswapCopy: readFileSync(here('../../widget/osaswap/OSASWAP_COMMIT'), 'utf8').trim() }
	: await fetch(new URL('/api/version', TARGET))
			.then((r) => r.json())
			.catch((e) => ({ unknown: String(e) }));
console.log('A/B against', TARGET, JSON.stringify(BUILD));
const outFile = process.argv[2].replace(/\.json$/, '.out.json');
const save = () =>
	writeFileSync(
		outFile,
		JSON.stringify({ target: TARGET, build: BUILD, results }, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 1)
	);

for (const C of cases) {
	if (only && !only.has(C.name)) continue;
	const t = Date.now();
	const s = await siteOnce(C);
	const k = await sdk(C);
	let verdict;
	if (s.error) verdict = `NOT COMPARED: the page failed twice (${s.error})`;
	else if (C.btc && s.address && k.address)
		verdict = `${s.address === k.address ? 'SAME ADDRESS' : 'DIFFERENT ADDRESS'}, ${s.instruction?.includes(k.instruction) ? 'SAME INSTRUCTION' : 'DIFFERENT INSTRUCTION'}`;
	else if (C.btc && k.refused && (s.blocked || s.tail)) verdict = refusal(s.card ?? s.tail, k.refused);
	else if (C.btc) verdict = 'NO ADDRESS';
	else if (s.ops && k.ops) {
		const parsed = (ops) => ops.map(([t, o]) => [t, o.json ? { ...o, json: JSON.parse(o.json) } : o]);
		const rc = (ops) => parsed(ops).map(([, o]) => o.json?.rc_limit).find((v) => v != null);
		const norm = (ops) => JSON.stringify(parsed(ops).map(([t, o]) => [t, o.json ? { ...o, json: { ...o.json, rc_limit: 0 } } : o]));
		if (JSON.stringify(s.ops) === JSON.stringify(k.ops)) verdict = 'SAME OPS';
		else if (norm(s.ops) === norm(k.ops) && Math.abs(Number(rc(s.ops)) - Number(rc(k.ops))) <= 50)
			verdict = `SAME OPS but rc_limit (live RC) site ${rc(s.ops)} sdk ${rc(k.ops)}`;
		else verdict = 'DIFFERENT OPS';
	}
	else if (k.refused && (s.blocked || (!s.ops && s.tail))) verdict = refusal(s.card ?? s.tail, k.refused);
	else verdict = 'MISMATCH';
	const row = { name: C.name, verdict, ms: Date.now() - t, site: s, sdk: k };
	results.push(row);
	save();
	console.log(C.name, verdict, `${row.ms} ms`, `[${(s.nets || []).join('/')}]`, verdict.startsWith('SAME') ? '' : JSON.stringify({ site: { ...s, card: s.card?.slice(0, 700) }, sdk: k }).slice(0, 2500));
}
save();
await browser.close();
process.exit(0);
