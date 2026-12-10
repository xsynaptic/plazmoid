import { configDefaults, defineProject } from 'vitest/config';

const STRYKER_MUTATOR_WORKER = process.env.STRYKER_MUTATOR_WORKER;

export default defineProject({
	define: { __DEV__: 'true' },
	// Stryker loads this config on its own from the repository root, so the root is pinned to this folder
	root: import.meta.dirname,
	test: {
		environment: 'happy-dom',
		// Stryker's sandboxes hold copies of the suite
		exclude: [...configDefaults.exclude, '.cache/**'],
		include: ['test/**/*.test.ts'],
		name: 'ui',
		restoreMocks: true,
		setupFiles: [
			'test/setup.ts',
			...(STRYKER_MUTATOR_WORKER === undefined ? [] : ['test/stryker-seed.ts']),
		],
		// Under Stryker a failed test counts as a kill, so a slow mutant is left to Stryker's own timeout
		testTimeout: STRYKER_MUTATOR_WORKER === undefined ? 15_000 : 0,
		unstubGlobals: true,
	},
});
