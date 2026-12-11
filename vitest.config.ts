import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// Silences the hint to try a `vm` pool, which measured 61 s against the default's 17 s here, with timeouts
		experimental: { diagnostics: { environment: false } },
		projects: ['packages/*', 'playground'],
	},
});
