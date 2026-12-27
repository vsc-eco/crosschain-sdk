// After vite + tsup.
//
// Fonts. The element loads dist/osaswap-swap.css at run time, found with
// new URL('./osaswap-swap.css', import.meta.url). An app that bundles the
// widget (the React entry, or an import of the element) has its bundler copy
// that file as it is, so the CSS's own url(./fonts/...) then point beside the
// copy, where no font is: the card fell back to the system font (found on a
// partner site built with Vite, 23.12). So the fonts are registered from the
// entry script instead, each with a literal new URL('./fonts/...',
// import.meta.url), which Vite and webpack copy with the app; and the runtime
// stylesheet carries no @font-face. Loaded from a script tag, the same URLs
// are the dist folder's own files.
//
// The CSS export names 0.0.x pages import (with stylesheet="none" they are
// the whole stylesheet, @font-face included, for a bundler to resolve):
// styles.css            = the stylesheet, at dist/ like the fonts
// themes/osaswap-dark.css, themes/altera-dark.css = the same one folder down,
//                         so their font paths start with ../
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const CSS = 'dist/osaswap-swap.css';
const ENTRY = 'dist/osaswap-swap.js';
const css = readFileSync(CSS, 'utf8');

mkdirSync('dist/themes', { recursive: true });
writeFileSync('dist/styles.css', css);
const down = css.split('url(./').join('url(../');
for (const to of ['dist/themes/osaswap-dark.css', 'dist/themes/altera-dark.css']) writeFileSync(to, down);

const FACE = /@font-face\{([^}]*)\}/g;
const faces = [...css.matchAll(FACE)].map(([, body]) => {
	const d = {};
	for (const part of body.split(';')) {
		const i = part.indexOf(':');
		if (i > 0) d[part.slice(0, i).trim()] = part.slice(i + 1).trim();
	}
	const src = /^url\((\.\/[^)"']+)\)\s*format\("([^"]+)"\)$/.exec(d.src ?? '');
	if (!src || !d['font-family']) throw new Error(`post-build: an @font-face this script cannot read: ${body.slice(0, 120)}`);
	const descriptors = {};
	for (const [css, js] of [
		['font-style', 'style'],
		['font-weight', 'weight'],
		['font-stretch', 'stretch'],
		['font-display', 'display'],
		['unicode-range', 'unicodeRange']
	])
		if (d[css]) descriptors[js] = d[css];
	return { family: d['font-family'].replace(/^["']|["']$/g, ''), url: src[1], format: src[2], descriptors };
});
if (faces.length === 0) throw new Error('post-build: no @font-face in the stylesheet: recheck the fonts');

const MARK = '/* osaswap-swap fonts */';
let entry = readFileSync(ENTRY, 'utf8');
if (entry.includes(MARK)) throw new Error('post-build: the entry already has the fonts (run vite build first)');
const list = faces
	.map((f) => `[${JSON.stringify(f.family)},new URL(${JSON.stringify(f.url)},import.meta.url),${JSON.stringify(f.format)},${JSON.stringify(f.descriptors)}]`)
	.join(',\n');
const fonts = `${MARK}
;(()=>{try{if(typeof document==="undefined"||typeof FontFace!=="function"||!document.fonts)return;for(const[f,u,t,d]of[
${list}
])document.fonts.add(new FontFace(f,'url("'+u.href+'") format("'+t+'")',d))}catch(e){console.warn("<osaswap-swap>: fonts not registered",e)}})();
`;
const MAP = '//# sourceMappingURL=';
const at = entry.lastIndexOf(MAP);
entry = at >= 0 ? entry.slice(0, at) + fonts + entry.slice(at) : entry + '\n' + fonts;
writeFileSync(ENTRY, entry);

const bare = css.replace(FACE, '');
if (bare.includes('@font-face')) throw new Error('post-build: @font-face left in the runtime stylesheet');
writeFileSync(CSS, bare);
console.log(`post-build: ${faces.length} fonts registered from the entry; styles.css and themes/ keep @font-face`);
