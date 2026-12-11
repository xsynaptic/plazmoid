import { mergeConfig } from 'vitest/config';

import {
	fakesSetup,
	sharedAndIsolatedFiles,
	sourceProject,
	standInSetup,
} from '../../vitest.project.ts';

export default mergeConfig(
	sourceProject('player', import.meta.dirname, sharedAndIsolatedFiles('src/**/*.test.ts')),
	{ test: { setupFiles: [fakesSetup, standInSetup] } },
);
