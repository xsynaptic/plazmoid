import type { KnipConfig } from 'knip';

export default {
	// A stale ignore is a suppression that outlived its reason
	treatConfigHintsAsErrors: true,
	workspaces: {
		'.': {
			entry: ['stryker-seed.ts'],
			ignoreDependencies: [
				// Indirect peer of `@xsynaptic/eslint-config`'s getAstroConfig({ a11y: 'strict' })
				'eslint-plugin-jsx-a11y',
			],
		},
		'packages/plazmoid-player': {
			// The type fixtures, each its own program
			entry: ['type-fixtures/*/*.ts'],
		},
		'packages/plazmoid-wavedata': {
			// The cross-check tests run them when installed, and skip otherwise
			ignoreBinaries: ['audiowaveform', 'ffmpeg'],
		},
	},
} satisfies KnipConfig;
