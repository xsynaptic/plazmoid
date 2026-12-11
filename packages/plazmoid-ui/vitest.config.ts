import { mergeConfig } from 'vitest/config';

import {
	fakesSetup,
	sharedAndIsolatedFiles,
	sourceProject,
	standInSetup,
	strykerTimeout,
} from '../../vitest.project.ts';

export default mergeConfig(
	sourceProject('ui', import.meta.dirname, sharedAndIsolatedFiles('test/**/*.test.ts')),
	{
		define: { __DEV__: 'true' },
		test: {
			setupFiles: [fakesSetup, standInSetup, 'test/setup.ts'],
			testTimeout: strykerTimeout(15_000),
		},
	},
);
