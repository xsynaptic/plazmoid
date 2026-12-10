import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// vmThreads measured within noise of the default pool here
		experimental: { diagnostics: { environment: false } },
		// happy-dom cannot compute plazmoid-ui's layered rules, so its stylesheet check never passes
		onConsoleLog: (log) => !log.includes('draws blank without @xsynaptic/plazmoid-ui'),
		projects: ['packages/*', 'playground'],
	},
});
