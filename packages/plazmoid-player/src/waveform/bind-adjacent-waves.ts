import type { PlayerStore, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';
import type { AdjacentWave, SonicWaveform } from '@xsynaptic/sonic-ui';

import { bind, nextTrack, previousTrack, toDurationSeconds } from '@xsynaptic/plazmoid-core';

import type { PeaksReader } from '#waveform/waveform-peaks.ts';

import { toTrackStartMarker } from '#waveform/cue-markers.ts';
import { knownWaveform } from '#waveform/known-waveform.ts';
import { openPeaks, peekPeaks } from '#waveform/waveform-peaks.ts';

interface AdjacentSource {
	track: QueuedTrack | undefined;
	waveform: ReturnType<typeof knownWaveform>;
}

interface NextSource extends AdjacentSource {
	isPending: boolean;
}

export function bindAdjacentWaves(
	waveform: SonicWaveform,
	store: PlayerStoreApi,
	signal: AbortSignal,
): void {
	bind(
		store,
		(state) => adjacentSource(state, previousTrack(state)),
		(source) => {
			waveform.previousWave = previousWave(source);
		},
		signal,
	);
	bind(
		store,
		(state) => {
			const track = nextTrack(state);
			const isPending =
				track !== undefined &&
				state.urls?.detail !== undefined &&
				!state.details.has(track.trackId);

			return { ...adjacentSource(state, track), isPending };
		},
		(source) => {
			waveform.nextWave = nextWave(waveform, source);
		},
		signal,
	);
}

function adjacentSource(state: PlayerStore, track: QueuedTrack | undefined): AdjacentSource {
	return { track, waveform: knownWaveform(track && state.details.get(track.trackId)) };
}

// Cache only; asking for peaks would fetch a track that already played
function previousWave({ track, waveform }: AdjacentSource): AdjacentWave | undefined {
	const reader = waveform?.url === undefined ? undefined : peekPeaks(waveform.url);
	const durationSeconds = reader?.durationSeconds ?? toDurationSeconds(track);
	if (durationSeconds === undefined) return undefined;
	if (!reader) return { durationSeconds };

	return { durationSeconds, peaks: reader.peaks, pending: reader.pending(0, durationSeconds) };
}

function nextWave(
	waveform: SonicWaveform,
	{ isPending, track, waveform: source }: NextSource,
): AdjacentWave | undefined {
	if (!track) return undefined;

	const reader = openedReader(source);
	const durationSeconds = reader?.durationSeconds ?? toDurationSeconds(track);
	if (durationSeconds === undefined) return undefined;

	const shown: AdjacentWave = { durationSeconds, markers: [toTrackStartMarker(track)] };

	if (isPending) return { ...shown, pending: [[0, durationSeconds]] };

	return reader ? feedNext(waveform, shown, reader) : shown;
}

function openedReader(source: AdjacentSource['waveform']): PeaksReader | undefined {
	return source?.url === undefined ? undefined : openPeaks(source.url, source);
}

function feedNext(waveform: SonicWaveform, shown: AdjacentWave, reader: PeaksReader): AdjacentWave {
	const fed: AdjacentWave = {
		...shown,
		peaks: reader.peaks,
		requestPeaks: (fromSeconds, toSeconds) => {
			const changed = reader.request(fromSeconds, toSeconds);

			waveform.nextWave = { ...fed, pending: reader.pending(fromSeconds, toSeconds) };

			return changed;
		},
	};

	return fed;
}
