import type { UserWorkspaceConfig } from 'vitest/config';

import { fileURLToPath } from 'node:url';
import { configDefaults, defineProject } from 'vitest/config';

const isUnderStryker = process.env.STRYKER_MUTATOR_WORKER !== undefined;

function setupFile(name: string): string {
	return fileURLToPath(new URL(name, import.meta.url));
}

const strykerTest = {
	// Stryker's sandboxes hold copies of the suite
	exclude: [...configDefaults.exclude, '.cache/**'],
	setupFiles: isUnderStryker ? [setupFile('stryker-seed.ts')] : [],
};

export const consoleSetup = setupFile('vitest.console.ts');

export const fakesSetup = setupFile('vitest.fakes.ts');

export const standInSetup = setupFile('vitest.stand-in.ts');

// Under Stryker a failed test counts as a kill, so a slow mutant is left to Stryker's own timeout
export function strykerTimeout(timeout: number): number {
	return isUnderStryker ? 0 : timeout;
}

type TestFiles = Pick<NonNullable<UserWorkspaceConfig['test']>, 'include' | 'isolate' | 'projects'>;

export function sharedFiles(include: string): TestFiles {
	return { include: [include], isolate: false };
}

// Vitest adds a project's `include` to its parent's, so a config that uses this sets no `include` of its own
export function sharedAndIsolatedFiles(include: string): TestFiles {
	const isolated = include.replace(/\.test\.ts$/, '.isolated.test.ts');

	return {
		projects: [
			{ test: { exclude: [isolated], include: [include], isolate: false, name: 'shared' } },
			{ test: { include: [isolated], name: 'isolated' } },
		],
	};
}

// Stryker loads a package's config on its own from the repository root, so the root is pinned to the package
export function sourceProject(name: string, root: string, files: TestFiles) {
	return defineProject({
		root,
		test: {
			environment: 'happy-dom',
			environmentOptions: { happyDOM: { settings: { enableCSSFileLoading: true } } },
			exclude: strykerTest.exclude,
			name,
			restoreMocks: true,
			setupFiles: [...strykerTest.setupFiles, consoleSetup],
			testTimeout: strykerTimeout(5000),
			unstubGlobals: true,
			...files,
		},
	});
}
