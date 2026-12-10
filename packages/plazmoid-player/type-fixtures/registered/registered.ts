import type { CuePoint, PlayerStoreOptions, Track } from '@xsynaptic/plazmoid-core';
import type { PlayerOptions } from '@xsynaptic/plazmoid-player';
import type { AstroPlayerConfig, AstroPlayerHooks } from '@xsynaptic/plazmoid-player/astro';

import { createMemoryStorage, createPlayerStore } from '@xsynaptic/plazmoid-core';

function parseBpm(value: unknown): undefined | { bpm?: string } {
	if (typeof value !== 'object' || value === null) return undefined;

	const bpm: unknown = Reflect.get(value, 'bpm');

	return typeof bpm === 'string' ? { bpm } : {};
}

const storage = createMemoryStorage();

export const narrowedBpm: string | undefined = ({} as Track).metadata?.bpm;
export const narrowedCueBpm: string | undefined = ({} as CuePoint).metadata?.bpm;

export const track = {
	artistLine: '',
	// @ts-expect-error a registered track metadata field takes its registered type
	metadata: { bpm: 128 },
	releaseTitle: '',
	title: '',
	trackId: '',
} satisfies Track;

export const parsed = createPlayerStore({
	parseCueMetadata: parseBpm,
	parseTrackMetadata: parseBpm,
	storage,
});

// @ts-expect-error the parsers are required once metadata is registered
export const unparsed = createPlayerStore({ storage });

// @ts-expect-error each registered metadata needs its own parser
export const halfParsed: PlayerStoreOptions = { parseTrackMetadata: parseBpm, storage };

export const wrongParser: PlayerStoreOptions = {
	parseCueMetadata: parseBpm,
	// @ts-expect-error a parser returns the registered type
	parseTrackMetadata: (value: unknown) => (value === undefined ? undefined : { bpm: 1 }),
	storage,
};

const player = {} as AstroPlayerConfig['player'];

export const config: AstroPlayerConfig = {
	parseCueMetadata: parseBpm,
	parseTrackMetadata: parseBpm,
	player,
	stylesheetUrl: '',
	urls: () => ({}),
};

// @ts-expect-error the mount's parsers are required once metadata is registered
export const unparsedConfig: AstroPlayerConfig = { player, stylesheetUrl: '', urls: () => ({}) };

export const hooks: AstroPlayerHooks = {
	queueHeader: ({ clear, shuffle, store }) => {
		const bpm: string | undefined = store.getState().queue[0]?.metadata?.bpm;

		return bpm === undefined ? [shuffle, clear] : [shuffle];
	},
	renderCueMetadata: (cue, track) => {
		const cueBpm: string | undefined = cue.metadata?.bpm;
		const tags: ReadonlyArray<string> | undefined = track.metadata?.tags;

		return `${cueBpm ?? ''} ${tags?.join(' ') ?? ''}`;
	},
	renderTrackMetadata: (track) => track.metadata?.bpm,
};

export const options: Pick<PlayerOptions, 'renderTrackMetadata'> = {
	renderTrackMetadata: (track) => {
		// @ts-expect-error a renderer reads the registered type, where `bpm` is a string
		const bpm: number | undefined = track.metadata?.bpm;

		return bpm === undefined ? undefined : String(bpm);
	},
};
