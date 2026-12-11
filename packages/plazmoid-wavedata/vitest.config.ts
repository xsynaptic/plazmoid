import { mergeConfig } from 'vitest/config';

import { sharedFiles, sourceProject } from '../../vitest.project.ts';

export default mergeConfig(
	sourceProject('wavedata', import.meta.dirname, sharedFiles('src/**/*.test.ts')),
	{ test: { environment: 'node' } },
);
