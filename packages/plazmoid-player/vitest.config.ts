import { mergeConfig } from 'vitest/config';

import {
	fakesSetup,
	sharedAndIsolatedFiles,
	sourceProject,
	standInSetup,
	strykerTimeout,
} from '../../vitest.project.ts';

export default mergeConfig(
	sourceProject('player', import.meta.dirname, sharedAndIsolatedFiles('src/**/*.test.ts')),
	{ test: { setupFiles: [fakesSetup, standInSetup], testTimeout: strykerTimeout(15_000) } },
);
