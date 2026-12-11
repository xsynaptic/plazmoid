import { defineProject } from 'vitest/config';

export default defineProject({
	test: {
		environment: 'node',
		isolate: false,
		name: 'wavedata',
		restoreMocks: true,
		unstubGlobals: true,
	},
});
