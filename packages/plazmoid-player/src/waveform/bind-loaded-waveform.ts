import type { PlayerStore, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';
import type { SonicWaveform } from '@xsynaptic/sonic-ui';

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

interface LoadedWaveformOptions {
	showsPending: boolean;
}

// eslint-disable-next-line max-params -- control, store and lifetime read left to right as `bind` does, then the options
export function bindLoadedWaveform(
	waveform: SonicWaveform,
	store: PlayerStoreApi,
	signal: AbortSignal,
	options: LoadedWaveformOptions,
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
			feedReader(waveform, reader, options);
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

function feedReader(
	waveform: SonicWaveform,
	reader: PeaksReader | undefined,
	{ showsPending }: LoadedWaveformOptions,
): void {
	waveform.bands = reader?.bands;
	waveform.peaks = reader?.peaks;
	waveform.pending = undefined;
	waveform.requestPeaks =
		reader &&
		((fromSeconds, toSeconds) => {
			const changed = reader.request(fromSeconds, toSeconds);

			if (showsPending) waveform.pending = reader.pending(fromSeconds, toSeconds);

			return changed;
		});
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
