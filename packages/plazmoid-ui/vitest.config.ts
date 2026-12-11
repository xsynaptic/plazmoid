import { defineProject } from 'vitest/config';

import { sharedAndIsolatedFiles, strykerTest, strykerTimeout } from '../../vitest.project.ts';

export default defineProject({
	define: { __DEV__: 'true' },
	root: import.meta.dirname,
	test: {
		environment: 'happy-dom',
		exclude: strykerTest.exclude,
		name: 'ui',
		restoreMocks: true,
		setupFiles: ['test/setup.ts', ...strykerTest.setupFiles],
		testTimeout: strykerTimeout(15_000),
		unstubGlobals: true,
		...sharedAndIsolatedFiles('test/**/*.test.ts'),
	},
});
