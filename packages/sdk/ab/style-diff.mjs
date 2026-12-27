/**
 * The widget's look against osaswap.com, element by element.
 *
 * Both pages are driven to the same states in headless Chrome (logged out; a
 * Hive login with a 1 HIVE to HBD quote and its details open; Advanced with the
 * slippage popover; the token picker; Review; Review after the wallet refused;
 * a Bitcoin payout with an address) and the computed style of every element of
 * the swap screen, or of the dialog, is compared. The wallet is the recording
 * stub (keychain-stub.js): nothing is signed or sent.
 *
 *   AB_USER=<hive account> AB_WIDGET=http://127.0.0.1:<port>/test-page/clean.html \
 *     [CHROME=/path/to/chrome] [PLAYWRIGHT=<dir with node_modules/playwright>] \
 *     node ab/style-diff.mjs [width ...]
 *
 * AB_WIDGET is packages/widget served statically (test-page/clean.html: no host
 * styles, the fee named "OsaSwap fee", heading, tags and background on as on
 * the site). Widths default to 1366 and 390.
 *
 * AB_SITE=<url> compares against another build of the site (an altera-app
 * branch served locally) instead of osaswap.com.
 *
 * AB_THEME=light compares the light theme: osaswap.com with its own stored
 * choice set to light (localStorage "theme", src/lib/theme.ts), against
 * test-page/clean-light.html (theme="light").
 *
 * A difference in anything but size fails the run: the widget's single
 * stylesheet can order two equally specific OsaSwap rules differently from the
 * site's, and the later one wins (see the Max chip patch in
 * packages/widget/shims/patches.ts). Sizes are only counted: the host page's
 * column is not osaswap.com's, and the amount field shrinks its text to fit.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const require = createRequire(process.env.PLAYWRIGHT ? `${process.env.PLAYWRIGHT.replace(/\/$/, '')}/` : import.meta.url);
const { chromium } = require('playwright');

const USER = process.env.AB_USER;
const THEME = process.env.AB_THEME === 'light' ? 'light' : 'dark';
const WIDGET = process.env.AB_WIDGET;
const SITE = process.env.AB_SITE || 'https://osaswap.com/';
if (!USER || !WIDGET) {
	console.error('usage: AB_USER=<hive account> AB_WIDGET=<clean widget page> node ab/style-diff.mjs [width ...]');
	process.exit(2);
}
const STUB = readFileSync(here('./keychain-stub.js'), 'utf8');
const WIDTHS = process.argv.slice(2).map(Number).filter(Boolean);
const PROPS = ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'background-color', 'background-image', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'border-top-width', 'border-top-style', 'border-top-color', 'border-bottom-width', 'border-radius', 'width', 'height', 'gap', 'display', 'opacity', 'box-shadow', 'text-transform', 'text-align', 'position', 'visibility'];
const SIZE = new Set(['width', 'height']);
/** Follow from the column width: the amount field fits its text to the box. */
const FITTED = new Set(['font-size', 'line-height']);

/** Runs in the page: every element under the last `sel` whose text has `marker`. */
function grab([sel, marker, props]) {
	let root = null;
	for (const e of document.querySelectorAll(sel)) if (!marker || e.innerText.includes(marker)) root = e;
	if (!root) return null;
	const out = [];
	const walk = (el, path) => {
		const cls = [...el.classList].filter((c) => !/^svelte-|^s-/.test(c)).join('.');
		const id = path + '/' + el.tagName.toLowerCase() + (cls ? '.' + cls : '');
		const cs = getComputedStyle(el);
		const r = el.getBoundingClientRect();
		const st = {};
		for (const p of props) st[p] = p === 'width' ? Math.round(r.width) : p === 'height' ? Math.round(r.height) : cs.getPropertyValue(p);
		st.tag = el.tagName.toLowerCase();
		out.push([id, st]);
		for (const c of el.children) walk(c, id);
	};
	walk(root, '');
	return out;
}

async function states(url, width) {
	const ctx = await browser.newContext({ viewport: { width, height: 1000 } });
	await ctx.addInitScript(STUB);
	// osaswap.com reads the stored choice before it paints; the widget ignores it.
	if (THEME === 'light') await ctx.addInitScript(() => localStorage.setItem('theme', 'light'));
	const page = await ctx.newPage();
	const snap = (sel, marker) => page.evaluate(grab, [sel, marker, PROPS]);
	const region = () => page.getByRole('region', { name: 'Swap' }).first();
	const pick = async (i, sym) => {
		const coins = region().locator('button').filter({ hasText: /^\s*(HIVE|HBD|BTC|ETH|USDC|[A-Z0-9]{2,12})\s*$/ });
		await coins.nth(i).click();
		await page.waitForTimeout(1200);
		await page.getByRole('dialog').last().getByText(sym, { exact: true }).first().click();
		await page.waitForTimeout(2000);
	};
	const amount = async (v) => {
		await region().getByRole('spinbutton').first().fill(v);
		await page.waitForTimeout(6000);
	};
	const S = {};
	try {
		await page.goto(url);
		await page.waitForTimeout(9000);
		S.logged_out = await snap('.swap-screen');
		await page.getByRole('button', { name: 'Connect wallet' }).first().click();
		await page.getByRole('button', { name: 'Hive Login' }).click();
		await page.getByRole('textbox', { name: 'Username:' }).fill(USER);
		await page.getByRole('button', { name: 'Login', exact: true }).click();
		await page.waitForTimeout(6000);
		await pick(1, 'HBD');
		await amount('1');
		await region().getByRole('button', { name: /Details/ }).click().catch(() => {});
		await page.waitForTimeout(1200);
		S.quote_details = await snap('.swap-screen');
		await region().getByText('Advanced', { exact: true }).click();
		await page.waitForTimeout(1200);
		await region().getByRole('button', { name: /^Max slippage/ }).click();
		await page.waitForTimeout(800);
		S.advanced_slippage = await snap('.swap-screen');
		await page.keyboard.press('Escape');
		await region().getByText('Advanced', { exact: true }).click();
		await page.waitForTimeout(1200);
		await region().locator('button').filter({ hasText: /^\s*HIVE\s*$/ }).first().click();
		await page.waitForTimeout(1500);
		S.picker = await snap('[role=dialog]', 'Select a token');
		await page.keyboard.press('Escape');
		await page.waitForTimeout(800);
		await page.getByRole('button', { name: 'Review Swap' }).click();
		await page.waitForTimeout(3500);
		S.review = await snap('[role=dialog]', "You're swapping");
		const n0 = await page.evaluate(() => (window.__osaRec ?? []).length);
		await page.getByRole('dialog').last().getByRole('button', { name: 'Swap', exact: true }).click();
		for (let i = 0; i < 60; i++) {
			if (await page.evaluate((n) => (window.__osaRec ?? []).slice(n).some((r) => r.m === 'broadcast'), n0)) break;
			await page.waitForTimeout(400);
		}
		await page.waitForTimeout(1500);
		S.review_refused = await snap('[role=dialog]', "You're swapping");
		await page.getByRole('dialog').last().getByRole('button', { name: 'Back' }).click();
		await page.waitForTimeout(1500);
		await pick(1, 'BTC');
		await amount('300');
		await page.getByLabel('Recipient address').first().fill('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
		await page.waitForTimeout(3500);
		S.btc_payout = await snap('.swap-screen');
	} catch (e) {
		S.error = String(e.message).split('\n')[0];
	} finally {
		await ctx.close();
	}
	return S;
}

const browser = await chromium.launch({ headless: true, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
let failed = false;
for (const width of WIDTHS.length ? WIDTHS : [1366, 390]) {
	const site = await states(SITE, width);
	const widget = await states(WIDGET, width);
	console.log(`== ${width}px, ${THEME}`);
	if (site.error || widget.error) {
		console.log(`  NOT COMPARED: site ${site.error ?? 'ok'} | widget ${widget.error ?? 'ok'}`);
		failed = true;
		continue;
	}
	for (const k of Object.keys(site)) {
		const A = site[k];
		const B = widget[k];
		if (!A || !B) {
			console.log(`  ${k}: MISSING (site ${!!A}, widget ${!!B})`);
			failed = true;
			continue;
		}
		let style = 0;
		let size = 0;
		let path = 0;
		for (let i = 0; i < Math.max(A.length, B.length); i++) {
			const [pa, sa] = A[i] ?? ['(none)', {}];
			const [pb, sb] = B[i] ?? ['(none)', {}];
			if (pa !== pb) {
				if (++path <= 3) console.log(`  ${k}: element ${i} is ${pa.slice(-60)} on the site, ${pb.slice(-60)} in the widget`);
				continue;
			}
			const fitted = sa.tag === 'input' || sa.tag === 'textarea';
			const d = PROPS.filter((p) => sa[p] !== sb[p] && !SIZE.has(p) && !(fitted && FITTED.has(p)));
			if (PROPS.some((p) => SIZE.has(p) && Math.abs(sa[p] - sb[p]) > 1)) size++;
			if (d.length) {
				style++;
				console.log(`  ${k}: ${pa.split('/').slice(-2).join('/')}: ` + d.map((p) => `${p} ${sa[p]} -> ${sb[p]}`).join('; '));
			}
		}
		if (style || path) failed = true;
		console.log(`  ${k}: ${A.length} elements, ${style} style differences, ${path} structure differences (${size} differ in size only)`);
	}
}
await browser.close();
console.log(failed ? 'DIFFERENT' : 'SAME');
process.exit(failed ? 1 : 0);
