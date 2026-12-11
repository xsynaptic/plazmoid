import { mergeConfig } from 'vitest/config';

import { fakesSetup, sharedFiles, sourceProject } from '../../vitest.project.ts';

export default mergeConfig(
	sourceProject('core', import.meta.dirname, sharedFiles('src/**/*.test.ts')),
	{ test: { setupFiles: [fakesSetup] } },
);
