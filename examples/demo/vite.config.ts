import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
	plugins: [react()],
	// Aioha and dhive ship modern syntax; the widget builds for es2022 too.
	build: { target: 'es2022' },
	optimizeDeps: { esbuildOptions: { target: 'es2022' } },
	server: {
		port: 5173,
		// This machine only: the page can hold a signing key in its tab.
		host: '127.0.0.1'
	}
});
