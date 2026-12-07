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
import { createMetadataIntake } from '#store/metadata-intake.ts';
import { createPlaybackController } from '#store/playback-controller.ts';
import { createPlayedEntries } from '#store/played-entries.ts';
import { createPlayerPersistence } from '#store/player-persistence.ts';
import { createPreferenceActions } from '#store/preference-actions.ts';
import { createQueueActions } from '#store/queue-actions.ts';
import { bindQueueDetails } from '#store/queue-details.ts';
import { bindQueueRows } from '#store/queue-rows.ts';
import { createTransportActions } from '#store/transport-actions.ts';

export type { PlayerStore, PlayerStoreApi, PlayerStoreOptions } from '#store/player-types.ts';

const initialPlayerState: PlayerState = {
	currentIndex: undefined,
	currentTimeSeconds: 0,
	details: new Map(),
	diagnostic: undefined,
	durationSeconds: undefined,
	isMuted: false,
	isPaused: true,
	isShuffling: false,
	playbackError: undefined,
	playOrder: [],
	queue: [],
	seekSeconds: 10,
	status: 'idle',
	urls: undefined,
	volume: 1,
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
	const hydrationSteps: Array<() => void> = [];
	const playedEntries = createPlayedEntries();

	const store = createStore<PlayerStore>()((_set, _get, api) => {
		const persistence = createPlayerPersistence(api, options?.storage);
		const playback = createPlaybackController(api, createEngine);
		const { hydratePreferences, ...preferenceActions } = createPreferenceActions({ api, playback });
		const { hydrateQueue, ...queueActions } = createQueueActions({
			api,
			intake,
			persistence,
			playback,
		});

		hydrationSteps.push(
			() => {
				hydratePreferences(options ?? {});
			},
			hydrateQueue,
			persistence.bind,
		);

		return {
			...initialPlayerState,
			...preferenceActions,
			...queueActions,
			...createTransportActions({ api, playback }),
			hasPlayed: playedEntries.hasPlayed,
		};
	});

	// Inside the initializer `get()` is empty and its return overwrites any `set`
	for (const hydrate of hydrationSteps) hydrate();

	// After the stored detail lands, so a restored track is asked for without first reading as pending
	bindQueueDetails(store, intake);
	bindQueueRows(store);
	playedEntries.bind(store);

	return store;
}
