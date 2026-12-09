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
	let shownPrevious: AdjacentSource | undefined;

	bind(
		store,
		(state) => adjacentSource(state, previousTrack(state)),
		(source) => {
			shownPrevious = source;
			showPrevious(waveform, source, () => !signal.aborted && shownPrevious === source);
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
function showPrevious(
	waveform: SonicWaveform,
	{ track, waveform: source }: AdjacentSource,
	isShown: () => boolean,
): void {
	const reader = source?.url === undefined ? undefined : peekPeaks(source.url);

	if (reader) {
		void followPrevious(waveform, reader, isShown);
		return;
	}

	const durationSeconds = toDurationSeconds(track);

	waveform.previousWave = durationSeconds === undefined ? undefined : { durationSeconds };
}

// A chunk asked for before the crossing lands in place, with no `requestPeaks` here to settle
async function followPrevious(
	waveform: SonicWaveform,
	reader: PeaksReader,
	isShown: () => boolean,
): Promise<void> {
	const { durationSeconds, nextChange, peaks, pending } = reader;

	for (;;) {
		waveform.previousWave = withBands({ durationSeconds, peaks }, reader);
		if (pending(0, durationSeconds).length === 0) return;

		await nextChange();
		if (!isShown()) return;
	}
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
		...withBands(shown, reader),
		peaks: reader.peaks,
		requestPeaks: (fromSeconds, toSeconds) => {
			const changed = reader.request(fromSeconds, toSeconds);

			waveform.nextWave = { ...fed, pending: reader.pending(fromSeconds, toSeconds) };

			return changed;
		},
	};

	return fed;
}

function withBands(wave: AdjacentWave, { bands }: PeaksReader): AdjacentWave {
	return bands ? { ...wave, bands } : wave;
}
