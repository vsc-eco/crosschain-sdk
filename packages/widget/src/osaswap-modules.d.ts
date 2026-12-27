// The synced OsaSwap source (osaswap/) is typechecked where it is written, in
// OsaSwap's repo, against SvelteKit's generated types. Here its modules are
// external: the widget's own code (src/, shims/, tests/) is what this
// package's typecheck covers. Vite resolves the real files (vite.config.ts).
declare module '$lib/*';
declare module '$routes/*';
declare module '$src/*';
