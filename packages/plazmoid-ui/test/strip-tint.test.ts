import { assert, expect, test } from 'vitest';

import type { StripTintReady, StripTintSources } from '#lib/strip-tint.ts';
import type { TintCell, TintPalette } from '#lib/wave-tint.ts';

import { levelTable } from '#lib/band-levels.ts';
import { resamplePeaks } from '#lib/resample-peaks.ts';
import { stripTintReadiness, stripTints } from '#lib/strip-tint.ts';

// A black-to-white palette makes each tint's lightness equal to its palette position
const greyRamp: TintPalette = {
	peaksDepth: 0,
	steps: 0,
	stops: [
		{ chroma: 0, hue: 0, lightness: 0 },
		{ chroma: 0, hue: 0, lightness: 1 },
	],
	surfaceLightness: 0,
};

// Two bands stored as bytes across 48 dB, so a difference of 51 bytes is 9.6 dB
const bands = levelTable({
	bandCount: 2,
	levels: Uint8Array.from([128, 128, 128, 179, 179, 128, 128, 128, 128, 230, 128, 128]),
	medians: [128, 128],
	minDecibels: -48,
});

function readyFor(cell: TintCell, sources: StripTintSources): StripTintReady {
	const readiness = stripTintReadiness(cell, sources);
	assert(readiness.isReady, 'The strip tint is not ready');

	return readiness;
}

function lightnesses(tints: Array<{ lightness: number }>): Array<number> {
	return tints.map(({ lightness }) => Math.round(lightness * 1000) / 1000);
}

test('a bar takes the mean balance of the rows it spans, at any ratio of rows to bars', () => {
	const sources = { bands, peaks: undefined, peaksRange: undefined };
	const tints = (count: number): Array<number> =>
		lightnesses(stripTints(readyFor({ hue: 'spectral' }, sources), [greyRamp, 12, count]));

	expect(tints(6)).toEqual([0.5, 0.9, 0.1, 0.5, 1, 0.5]);
	expect(tints(3)).toEqual([0.7, 0.3, 0.9]);
	expect(tints(4)).toEqual([0.5, 0.5, 0.5, 0.9]);
	expect(tints(12)).toEqual([0.5, 0.5, 0.9, 0.9, 0.1, 0.1, 0.5, 0.5, 1, 1, 0.5, 0.5]);
});

test('with more bars than rows, each bar takes the row its peak is drawn from', () => {
	const sixRows = levelTable({
		bandCount: 2,
		levels: Uint8Array.from([128, 128, 128, 179, 128, 230, 179, 128, 230, 128, 128, 153]),
		medians: [128, 128],
		minDecibels: -48,
	});
	const ready = readyFor(
		{ hue: 'spectral' },
		{ bands: sixRows, peaks: undefined, peaksRange: undefined },
	);
	const rowTints = lightnesses(stripTints(ready, [greyRamp, 12, 6]));
	// Upsampled peaks interpolate between rows, so a ramp of row numbers reads back where each bar is drawn from
	const drawnFrom = resamplePeaks([0, 1, 2, 3, 4, 5], 9).map((row) => Math.round(row));

	expect(lightnesses(stripTints(ready, [greyRamp, 12, 9]))).toEqual(
		drawnFrom.map((row) => rowTints[row]),
	);
});

test('a spectral energy strip brightens the hue where a bar is louder', () => {
	const evenBands = levelTable({
		bandCount: 2,
		levels: new Uint8Array(4).fill(128),
		medians: [128, 128],
		minDecibels: -48,
	});
	const sources = { bands: evenBands, peaks: [0.1, 0.4], peaksRange: [0.1, 0.4] as const };
	const ready = readyFor({ dynamics: 'energy', hue: 'spectral' }, sources);

	// An even balance sits mid-palette, dimmed by 0.55 + 0.45 × energy
	expect(lightnesses(stripTints(ready, [greyRamp, 12, 2]))).toEqual([0.275, 0.5]);
});

test('a centroid bar takes the mean centroid of its rows, and a leading middle band moves it', () => {
	const threeBands = levelTable({
		bandCount: 3,
		levels: Uint8Array.from([230, 128, 128, 230, 128, 128, 230, 230, 128, 230, 230, 128]),
		medians: [128, 128, 128],
		minDecibels: -48,
	});
	const sources = { bands: threeBands, peaks: undefined, peaksRange: undefined };
	const tints = (count: number): Array<number> =>
		lightnesses(stripTints(readyFor({ hue: 'centroid' }, sources), [greyRamp, 19.2, count]));

	// 102 bytes is 19.2 dB, so a leading band weighs ten times one at its median; a spectral balance reads 0 for all four
	expect(tints(4)).toEqual([0.125, 0.125, 0.286, 0.286]);
	expect(tints(1)).toEqual([0.205]);
});

test('rms reads the mean slice of a bar against the range, and onsets are dropped', () => {
	const peaks = [0.1, 0.1, 0.2, 0.2, 0.4, 0.8];
	const sources = { bands: undefined, peaks, peaksRange: [0.1, 0.4] as const };
	const readiness = stripTintReadiness({ dynamics: 'onsets' }, sources);

	expect(
		lightnesses(stripTints(readyFor({ dynamics: 'energy' }, sources), [greyRamp, 12, 3])),
	).toEqual([0, 0.5, 1]);
	expect(readiness).toEqual({ isReady: false, missing: undefined });
	expect(
		stripTintReadiness({ dynamics: 'onsets', hue: 'spectral' }, { ...sources, bands }),
	).toEqual({
		cell: { hue: 'spectral' },
		isReady: true,
		sources: { ...sources, bands },
	});
});

test('a strip tint missing its reference names it, and one with no data names nothing', () => {
	const bare = levelTable({ bandCount: 2, levels: new Uint8Array(4) });
	const peaks = [0.5];

	expect(
		stripTintReadiness({ hue: 'spectral' }, { bands: bare, peaks, peaksRange: undefined }),
	).toEqual({
		isReady: false,
		missing: 'bands.medians',
	});
	expect(
		stripTintReadiness({ dynamics: 'energy' }, { bands, peaks, peaksRange: [0.4, 0.2] }),
	).toEqual({
		isReady: false,
		missing: 'peaksRange',
	});
	expect(
		stripTintReadiness({ dynamics: 'energy' }, { bands, peaks: [], peaksRange: undefined }),
	).toEqual({
		isReady: false,
		missing: undefined,
	});
	expect(
		stripTintReadiness({ hue: 'spectral' }, { bands: undefined, peaks, peaksRange: undefined }),
	).toEqual({
		isReady: false,
		missing: undefined,
	});
	expect(
		stripTintReadiness({ dynamics: 'energy' }, { bands, peaks: undefined, peaksRange: [0.1, 0.4] }),
	).toEqual({
		isReady: false,
		missing: undefined,
	});
});

test('each reading needs only its own data, and empty data or an empty palette draws nothing', () => {
	const peaks = [0.2, 0.4];
	const peaksRange = [0.1, 0.4] as const;
	const empty = levelTable({ bandCount: 2, levels: new Uint8Array(1), medians: [1, 1] });

	expect(
		stripTintReadiness({ dynamics: 'energy' }, { bands: undefined, peaks, peaksRange }),
	).toMatchObject({
		cell: { dynamics: 'energy' },
		isReady: true,
	});
	expect(
		stripTintReadiness({ hue: 'spectral' }, { bands, peaks: undefined, peaksRange: undefined }),
	).toMatchObject({
		cell: { hue: 'spectral' },
		isReady: true,
	});
	expect(stripTintReadiness({ hue: 'spectral' }, { bands: empty, peaks, peaksRange })).toEqual({
		isReady: false,
		missing: undefined,
	});
	expect(stripTintReadiness({ dynamics: 'energy' }, { bands, peaks: [], peaksRange })).toEqual({
		isReady: false,
		missing: undefined,
	});
	expect(
		stripTints(readyFor({ dynamics: 'energy' }, { bands, peaks, peaksRange }), [
			{ ...greyRamp, stops: [] },
			12,
			2,
		]),
	).toEqual([]);
});
