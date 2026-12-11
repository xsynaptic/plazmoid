import { sharedAndIsolatedFiles, sourceProject } from '../../vitest.project.ts';

export default sourceProject(
	'player',
	import.meta.dirname,
	sharedAndIsolatedFiles('src/**/*.test.ts'),
);
