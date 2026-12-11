import { sharedFiles, sourceProject } from '../../vitest.project.ts';

export default sourceProject('core', import.meta.dirname, sharedFiles('src/**/*.test.ts'));
