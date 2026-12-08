import type { StoreApi } from 'zustand/vanilla';

import { createStore } from 'zustand/vanilla';

import type {
	PlayerState,
	PlayerStore,
	PlayerStoreApi,
	PlayerStoreArguments,
	WritablePlayerStoreOptions,
} from '#store/player-types.ts';

import { createAudioEngine } from '#engine/audio-engine.ts';
import { createQueueIds } from '#queue/queue-state.ts';
import { createMetadataIntake } from '#store/metadata-intake.ts';
import { createPlaybackController } from '#store/playback-controller.ts';
import { createPlayedEntries } from '#store/played-entries.ts';
import { createPlayerPersistence } from '#store/player-persistence.ts';
import { createPreferenceActions, initialPreferences } from '#store/preference-actions.ts';
import { createQueueActions } from '#store/queue-actions.ts';
import { bindQueueDetails } from '#store/queue-details.ts';
import { bindQueueRows } from '#store/queue-rows.ts';
import { createTransportActions } from '#store/transport-actions.ts';

export type { PlayerStore, PlayerStoreApi, PlayerStoreOptions } from '#store/player-types.ts';

const initialPlayerState: Omit<PlayerState, 'isMuted' | 'volume'> = {
	currentIndex: undefined,
	currentTimeSeconds: 0,
	details: new Map(),
	diagnostic: undefined,
	durationSeconds: undefined,
	isPaused: true,
	isShuffling: false,
	playbackError: undefined,
	playOrder: [],
	preparedQueueId: undefined,
	queue: [],
	seekSeconds: 10,
	status: 'idle',
	urls: undefined,
};

export function createPlayerStore(...[options]: PlayerStoreArguments): PlayerStoreApi {
	return createWritablePlayerStore(options);
}

// The action groups reach each other through `get()`, so they compose as one flat dispatch table
export function createWritablePlayerStore(
	options?: WritablePlayerStoreOptions,
): StoreApi<PlayerStore> {
	const createEngine = options?.createEngine ?? createAudioEngine;
	const intake = createMetadataIntake(options ?? {});
	const nextQueueId = createQueueIds();
	const persistence = createPlayerPersistence({ intake, nextQueueId, storage: options?.storage });
	const playedEntries = createPlayedEntries();

	const store = createStore<PlayerStore>()((_set, _get, api) => {
		const playback = createPlaybackController(api, createEngine);

		return {
			...initialPlayerState,
			...initialPreferences(options ?? {}),
			...persistence.restore(),
			...createPreferenceActions({ api, playback }),
			...createQueueActions({ api, intake, nextQueueId, playback }),
			...createTransportActions({ api, playback }),
			hasPlayed: playedEntries.hasPlayed,
		};
	});

	persistence.bind(store);
	bindQueueDetails(store, intake);
	bindQueueRows(store);
	playedEntries.bind(store);

	return store;
}
