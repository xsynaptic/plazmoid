import type { AdjacentWave, PzmButton, PzmWaveform, WaveformBands } from '@xsynaptic/plazmoid-ui';

import { staticPeaks } from '@xsynaptic/plazmoid-ui';

import { frameLoop } from '#scripts/frame-loop.ts';
import { readRegions } from '#scripts/read-regions.ts';
import {
	bandMedians,
	emptyLevels,
	fillLevels,
	framesPerSecond,
	minDecibels,
} from '#scripts/seeded-bands.ts';
import { seededPeaks } from '#scripts/seeded-peaks.ts';
import {
	emptyRms,
	emptySamples,
	fillSamples,
	pairsPerSecond,
	percentileRange,
} from '#scripts/seeded-samples.ts';

const run = document.querySelector<PzmButton>('[data-run]');

function play(waveform: PzmWaveform): void {
	let position = waveform.value;
	let reported = 0;

	waveform.readTime = () => position;
	waveform.addEventListener('change', () => {
		position = waveform.value;
	});
	frameLoop((elapsedSeconds, time) => {
		if (run?.pressed === false) return;

		position += elapsedSeconds * waveform.playbackRate;
		if (position >= waveform.max) position = waveform.min;
		if (time - reported < 250) return;

		reported = time;
		waveform.value = position;
	}).start();
}

function seededBands(
	seconds: number,
	bandCount: number,
	missing: ReadonlyArray<readonly [number, number]> = [],
): WaveformBands {
	const levels = emptyLevels(seconds, bandCount);
	let from = 0;

	for (const [start, end] of [...missing, [seconds, seconds] as const]) {
		fillLevels(levels, bandCount, [from, Math.floor(start * framesPerSecond)]);
		from = Math.ceil(end * framesPerSecond);
	}

	return {
		bandCount,
		framesPerSecond,
		levels,
		medians: bandMedians(levels, bandCount),
		minDecibels,
	};
}

function adjacentWave(seed: number, label: string, bandCount: number | undefined): AdjacentWave {
	const durationSeconds = 30;
	const samples = emptySamples(durationSeconds);

	fillSamples({ samples }, seededPeaks(seed), [0, durationSeconds * pairsPerSecond]);

	return {
		durationSeconds,
		markers: [{ label, start: 0 }],
		source: staticPeaks({
			bands: bandCount === undefined ? undefined : seededBands(durationSeconds, bandCount),
			peaks: { pairsPerSecond, samples },
		}),
	};
}

function placeAdjacent(waveform: PzmWaveform, seeds: string, bandCount: number | undefined): void {
	const [previous = 0, next = 0] = seeds.split(' ').map(Number);

	waveform.previousWave = adjacentWave(previous, 'Previous track', bandCount);
	waveform.nextWave = adjacentWave(next, 'Next track', bandCount);
}

for (const waveform of document.querySelectorAll<PzmWaveform>('pzm-waveform[data-samples]')) {
	const samples = emptySamples(waveform.max);
	const rms = waveform.dataset.rms === undefined ? undefined : emptyRms(waveform.max);
	const peaks = seededPeaks(Number(waveform.dataset.samples));
	const pending = readRegions(waveform.dataset.pending);
	let from = 0;

	for (const [start, end] of [...pending, [waveform.max, waveform.max] as const]) {
		fillSamples(rms ? { rms, samples } : { samples }, peaks, [
			from,
			Math.floor(start * pairsPerSecond),
		]);
		from = Math.ceil(end * pairsPerSecond);
	}
	const range = rms && percentileRange(rms, 128);
	const bandCount =
		waveform.dataset.bands === undefined ? undefined : Number(waveform.dataset.bands);

	waveform.source = staticPeaks({
		bands:
			bandCount === undefined
				? undefined
				: seededBands(waveform.max, bandCount, readRegions(waveform.dataset.bandsMissing)),
		peaks: rms
			? { pairsPerSecond, rms, ...(range ? { rmsRange: range } : {}), samples }
			: { pairsPerSecond, samples },
		pending,
	});
	if (waveform.dataset.adjacent !== undefined) {
		placeAdjacent(waveform, waveform.dataset.adjacent, bandCount);
	}
	if (waveform.playing) play(waveform);
}
