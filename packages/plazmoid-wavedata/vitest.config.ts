import { defineProject } from 'vitest/config';

export default defineProject({
	test: { environment: 'node', name: 'wavedata', restoreMocks: true, unstubGlobals: true },
});
