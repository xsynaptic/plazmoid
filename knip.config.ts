import type { KnipConfig } from 'knip';

export default {
	// A stale ignore is a suppression that outlived its reason
	treatConfigHintsAsErrors: true,
	workspaces: {
		'packages/plazmoid-player': {
			// The e2e page's script, loaded by the page's own HTML, and the type fixtures, each its own program
			entry: ['verify/e2e/page/host.ts', 'type-fixtures/*/*.ts'],
		},
		'packages/plazmoid-wavedata': {
			// The cross-check tests run them when installed, and skip otherwise
			ignoreBinaries: ['audiowaveform', 'ffmpeg'],
		},
	},
} satisfies KnipConfig;
