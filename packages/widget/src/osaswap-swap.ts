// Stand-in for dist/osaswap-swap.js (the element bundle Vite builds). The
// React and web-component entries import it for its side effect (registering
// <osaswap-swap>); tsup keeps that import external, so at runtime it is the
// real bundle beside them in dist/.
export {};
