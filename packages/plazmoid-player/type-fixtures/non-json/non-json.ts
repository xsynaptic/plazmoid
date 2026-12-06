import type { Track } from '@xsynaptic/plazmoid-core';

// A union with one member that is not JSON, so the whole type is rejected rather than narrowed to the JSON member
declare module '@xsynaptic/plazmoid-core' {
	interface PlazmoidRegister {
		trackMetadata: { kind: 'live'; venue: string } | { kind: 'release'; releasedAt: Date };
	}
}

export const track = {
	artistLine: '',
	// @ts-expect-error metadata that is not JSON cannot be registered, so no value fits, not even the JSON member
	metadata: { kind: 'live', venue: 'Hall' },
	releaseTitle: '',
	title: '',
	trackId: '',
} satisfies Track;
