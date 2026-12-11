import { defineProject } from 'vitest/config';

import { consoleSetup, fakesSetup, standInSetup } from '../vitest.project.ts';

// Playwright owns the `*.spec.ts` files in `e2e`
export default defineProject({
	test: {
		environment: 'happy-dom',
		include: ['test/**/*.test.ts'],
		isolate: false,
		name: 'playground',
		restoreMocks: true,
		setupFiles: [consoleSetup, fakesSetup, standInSetup],
		unstubGlobals: true,
	},
});
