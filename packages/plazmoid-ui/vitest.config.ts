import { mergeConfig } from 'vitest/config';

import { sharedAndIsolatedFiles, sourceProject, strykerTimeout } from '../../vitest.project.ts';

export default mergeConfig(
	sourceProject('ui', import.meta.dirname, sharedAndIsolatedFiles('test/**/*.test.ts')),
	{
		define: { __DEV__: 'true' },
		test: { setupFiles: ['test/setup.ts'], testTimeout: strykerTimeout(15_000) },
	},
);
