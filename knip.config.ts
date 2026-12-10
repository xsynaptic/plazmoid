import type { KnipConfig } from 'knip';

export default {
	// A stale ignore is a suppression that outlived its reason
	treatConfigHintsAsErrors: true,
	workspaces: {
		'.': {
			ignoreDependencies: [
				// Indirect peer of `@xsynaptic/eslint-config`'s getAstroConfig({ a11y: 'strict' })
				'eslint-plugin-jsx-a11y',
			],
		},
		'packages/plazmoid-player': {
			// The e2e page's script, loaded by the page's own HTML, and the type fixtures, each its own program
			entry: ['verify/e2e/page/host.ts', 'type-fixtures/*/*.ts'],
		},
		'packages/plazmoid-ui': {
			entry: ['test/stryker-seed.ts'],
		},
		'packages/plazmoid-wavedata': {
			// The cross-check tests run them when installed, and skip otherwise
			ignoreBinaries: ['audiowaveform', 'ffmpeg'],
		},
	},
} satisfies KnipConfig;
