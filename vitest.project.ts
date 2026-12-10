import { fileURLToPath } from 'node:url';
import { configDefaults, defineProject } from 'vitest/config';

const isUnderStryker = process.env.STRYKER_MUTATOR_WORKER !== undefined;

export const strykerTest = {
	// Stryker's sandboxes hold copies of the suite
	exclude: [...configDefaults.exclude, '.cache/**'],
	setupFiles: isUnderStryker ? [fileURLToPath(new URL('stryker-seed.ts', import.meta.url))] : [],
};

// Under Stryker a failed test counts as a kill, so a slow mutant is left to Stryker's own timeout
export function strykerTimeout(timeout: number): number {
	return isUnderStryker ? 0 : timeout;
}

// Stryker loads a package's config on its own from the repository root, so the root is pinned to the package
export function sourceProject(name: string, root: string) {
	return defineProject({
		root,
		test: {
			environment: 'happy-dom',
			environmentOptions: { happyDOM: { settings: { enableCSSFileLoading: true } } },
			exclude: strykerTest.exclude,
			include: ['src/**/*.test.ts'],
			name,
			restoreMocks: true,
			setupFiles: strykerTest.setupFiles,
			testTimeout: strykerTimeout(5000),
			unstubGlobals: true,
		},
	});
}
