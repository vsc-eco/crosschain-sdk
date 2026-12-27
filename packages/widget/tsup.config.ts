import { defineConfig } from 'tsup';

// The React component and the web-component entry. Both import the element
// bundle (dist/osaswap-swap.js, built by Vite first) as an external.
export default defineConfig({
	entry: { index: 'src/index.tsx', webcomponent: 'src/webcomponent.tsx' },
	format: ['esm'],
	dts: true,
	clean: false,
	sourcemap: true,
	target: 'es2022',
	external: ['react', 'react-dom', './osaswap-swap.js']
});
