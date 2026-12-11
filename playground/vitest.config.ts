import { defineProject } from 'vitest/config';

// Playwright owns the `*.spec.ts` files in `e2e`
export default defineProject({
	test: {
		environment: 'happy-dom',
		include: ['test/**/*.test.ts'],
		isolate: false,
		name: 'playground',
		restoreMocks: true,
		unstubGlobals: true,
	},
});
