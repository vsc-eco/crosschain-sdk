// OsaSwap's global styles, in its root layout's order (routes/+layout.svelte),
// then the embed's own frame. Scoped to .osaswap-widget at build.
import '@styles/reset.css';
import '@styles/colors.scss';
import '@styles/base.scss';
import '@styles/redesign.scss';
import '$lib/osa/osaswap-accents.css';
import '@fontsource-variable/noto-sans-mono';
import '@fontsource-variable/dm-sans';
import './embed.css';
