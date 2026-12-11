import { sharedFiles, sourceProject } from '../../vitest.project.ts';

export default sourceProject('stats', import.meta.dirname, sharedFiles('src/**/*.test.ts'));
