import type { PlayerStore, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';
import type { PzmWaveform } from '@xsynaptic/plazmoid-ui';

import {
	bind,
	displayedDetail,
	displayedTrack,
	nextTrack,
	previousTrack,
	toDurationSeconds,
} from '@xsynaptic/plazmoid-core';

import type { PeaksReader } from '#waveform/waveform-peaks.ts';

import { knownWaveform } from '#waveform/known-waveform.ts';
import { keepPeaks, openPeaks } from '#waveform/waveform-peaks.ts';

export function bindLoadedWaveform(
	waveform: PzmWaveform,
	store: PlayerStoreApi,
	signal: AbortSignal,
): void {
	let reader: PeaksReader | undefined;

	const showDuration = (): void => {
		const state = store.getState();

		waveform.max =
			state.durationSeconds ??
			reader?.durationSeconds ??
			toDurationSeconds(displayedTrack(state)) ??
			0;
	};

	waveform.readTime = store.getState().getCurrentTime;
	bind(
		store,
		(state) => knownWaveform(displayedDetail(state)),
		(source) => {
			reader = source?.url === undefined ? undefined : openPeaks(source.url, source);
			waveform.source = reader;
			showDuration();
		},
		signal,
	);
	bind(store, selectDuration, showDuration, signal);
	// The next track's first chunk lands while this one plays, so the waveform draws it at the crossing
	bind(
		store,
		preparedWaveform,
		(source) => {
			if (source?.url !== undefined) void openPeaks(source.url, source).request(0, 0);
		},
		signal,
	);
	bind(store, keptWavedata, keepPeaks, signal);
}

function keptWavedata(state: PlayerStore): Array<string | undefined> {
	return [previousTrack(state), displayedTrack(state), nextTrack(state), preparedTrack(state)].map(
		(track) => knownWaveform(track && state.details.get(track.trackId))?.url,
	);
}

function preparedTrack(state: PlayerStore): QueuedTrack | undefined {
	return state.queue.find(({ queueId }) => queueId === state.preparedQueueId);
}

function preparedWaveform(state: PlayerStore) {
	const track = preparedTrack(state);

	return knownWaveform(track && state.details.get(track.trackId));
}

function selectDuration(state: PlayerStore): number | undefined {
	return state.durationSeconds ?? toDurationSeconds(displayedTrack(state));
}
