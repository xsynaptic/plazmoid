import type { PlayerStore, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';
import type { AdjacentWave, PeaksSource, PzmWaveform } from '@xsynaptic/plazmoid-ui';

import { bind, nextTrack, previousTrack, toDurationSeconds } from '@xsynaptic/plazmoid-core';
import { staticPeaks } from '@xsynaptic/plazmoid-ui';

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
	waveform: PzmWaveform,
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
			waveform.nextWave = nextWave(source);
		},
		signal,
	);
}

function adjacentSource(state: PlayerStore, track: QueuedTrack | undefined): AdjacentSource {
	return { track, waveform: knownWaveform(track && state.details.get(track.trackId)) };
}

// A track that already played is never fetched, so a gap in it may never fill and none is pending
function cachedOnly(reader: PeaksReader): PeaksSource {
	return {
		bands: reader.bands,
		peaks: reader.peaks,
		pending: () => [],
		request: (fromSeconds, toSeconds) =>
			reader.pending(fromSeconds, toSeconds).length > 0 ? reader.nextChange() : undefined,
	};
}

function previousWave({ track, waveform: source }: AdjacentSource): AdjacentWave | undefined {
	const reader = source?.url === undefined ? undefined : peekPeaks(source.url);
	if (reader) return { durationSeconds: reader.durationSeconds, source: cachedOnly(reader) };

	const durationSeconds = toDurationSeconds(track);

	return durationSeconds === undefined ? undefined : { durationSeconds };
}

function openedReader(source: AdjacentSource['waveform']): PeaksReader | undefined {
	return source?.url === undefined ? undefined : openPeaks(source.url, source);
}

function nextWave({ isPending, track, waveform: source }: NextSource): AdjacentWave | undefined {
	if (!track) return undefined;

	const reader = openedReader(source);
	const durationSeconds = reader?.durationSeconds ?? toDurationSeconds(track);
	if (durationSeconds === undefined) return undefined;

	const shown: AdjacentWave = { durationSeconds, markers: [toTrackStartMarker(track)] };

	if (isPending) return { ...shown, source: staticPeaks({ pending: [[0, durationSeconds]] }) };

	return reader ? { ...shown, source: reader } : shown;
}
