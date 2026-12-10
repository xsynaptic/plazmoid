import { assert, expect, test } from 'vitest';

import type { WaveformBands } from '#lib/band-levels.ts';
import type { TintCell, TintPalette } from '#lib/wave-tint.ts';
import type { WaveformPeaks } from '#lib/waveform-buckets.ts';
import type {
	TintReady,
	TintSources,
	TintStrip,
	WaveformTint,
	WaveformTinter,
	WaveformTintInputs,
} from '#lib/waveform-tint.ts';

import { bandTable } from '#lib/band-levels.ts';
import { oklchOf } from '#lib/oklch.ts';
import {
	createWaveformTinter,
	onsetEdgeAt,
	smoothingAt,
	tintReadiness,
} from '#lib/waveform-tint.ts';

// A black-to-white palette makes each pixel's lightness equal to its palette position
const greyRamp: TintPalette = {
	peaksDepth: 0,
	steps: 0,
	stops: [
		{ chroma: 0, hue: 0, lightness: 0 },
		{ chroma: 0, hue: 0, lightness: 1 },
	],
	surfaceLightness: 0,
};

const zoomRange = { max: 320, min: 20, zoom: 80 };

interface View {
	pixelsPerSecond: number;
	startSeconds: number;
	width: number;
}

interface TintOptions {
	onsetEdge?: number;
	palette?: TintPalette;
	sensitivity?: number;
	smoothingMs?: number;
}

function inputsOf({
	onsetEdge = 0,
	palette = greyRamp,
	sensitivity = 12,
	smoothingMs = 0,
}: TintOptions): WaveformTintInputs {
	return {
		canvas: {} as CanvasRenderingContext2D,
		palette,
		peaksDepth: palette.peaksDepth,
		range: zoomRange,
		tintOnsetEdge: onsetEdge,
		tintSensitivity: sensitivity,
		tintSmoothing: [smoothingMs],
		tintSteps: palette.steps,
	};
}

function readyOf(sources: TintSources, cell: TintCell): TintReady {
	const readiness = tintReadiness(cell, sources);
	assert(readiness.isReady, 'The tint is not ready');

	return readiness;
}

function preparedTint(
	sources: TintSources,
	cell: TintCell,
	options: TintOptions = {},
): WaveformTint {
	const tint = createWaveformTinter().prepare(readyOf(sources, cell), inputsOf(options));
	assert(tint, 'The tint prepared nothing');

	return tint;
}

function stripOf(
	sources: TintSources,
	cell: TintCell,
	{ pixelsPerSecond, startSeconds, width, ...options }: TintOptions & View,
): TintStrip {
	const strip = preparedTint(sources, cell, options).stripFor({
		pixelsPerSecond,
		startSeconds,
		width,
	});
	assert(strip, 'The tint drew no strip');

	return strip;
}

function positionsOf(pixels: Uint8ClampedArray, count: number): Array<number> {
	return Array.from({ length: count }, (_pixel, index) => {
		const [red = 0, green = 0, blue = 0] = pixels.subarray(index * 4, index * 4 + 3);

		return Math.round(oklchOf([red, green, blue]).lightness * 100) / 100;
	});
}

// Two bands stored as bytes across 60 dB, so each byte step is 60 / 255 dB
function twoBands(frames: Array<[number, number]>, medians = [128, 128]): WaveformBands {
	return {
		bandCount: 2,
		framesPerSecond: 20,
		levels: Uint8Array.from(frames.flat()),
		medians,
		minDecibels: -60,
	};
}

function withoutMedians({ medians: _medians, ...bands }: WaveformBands): WaveformBands {
	return bands;
}

const oneFrameEach = { pixelsPerSecond: 20, startSeconds: 0 };

test('balance reads each band against its own median, not against the other band', () => {
	const sources = {
		bands: bandTable(
			twoBands(
				[
					[200, 100],
					[200, 200],
					[100, 200],
				],
				[200, 100],
			),
		),
		peaks: undefined,
	};
	const { base, count } = stripOf(sources, { hue: 'spectral' }, { ...oneFrameEach, width: 3 });

	// A difference of 100 bytes is 23.5 dB, which is past either end at a sensitivity of 12
	expect(positionsOf(base, count)).toEqual([0.5, 1, 1]);
});

test('balance limits each band to 24 dB from its median before taking the difference', () => {
	const sources = {
		bands: bandTable(
			twoBands(
				[
					[0, 255],
					[128, 255],
				],
				[128, 128],
			),
		),
		peaks: undefined,
	};
	const strip = stripOf(
		sources,
		{ hue: 'spectral' },
		{ ...oneFrameEach, sensitivity: 48, width: 2 },
	);

	// Silence sits 30 dB under the median and the highs 30 dB over it, and each counts as only 24
	expect(positionsOf(strip.base, strip.count)).toEqual([1, 0.75]);
});

test('smoothing averages the band readings over a time, and a group past each end feeds it', () => {
	const frames: Array<[number, number]> = Array.from({ length: 9 }, (_frame, index) => [
		128,
		index === 4 ? 179 : 128,
	]);
	const sources = { bands: bandTable(twoBands(frames)), peaks: undefined };
	const view = { pixelsPerSecond: 20, startSeconds: 0.1, width: 5 };
	const sharp = stripOf(sources, { hue: 'spectral' }, view);
	const smooth = stripOf(sources, { hue: 'spectral' }, { ...view, smoothingMs: 150 });

	// A rise of 51 bytes is 12 dB, a full step at this sensitivity, and smoothing spreads a third of it to each neighbour
	expect(sharp.x).toBe(-1);
	expect(positionsOf(sharp.base, sharp.count)).toEqual([0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5]);
	expect(positionsOf(smooth.base, smooth.count)).toEqual([0.5, 0.5, 0.67, 0.67, 0.67, 0.5, 0.5]);
});

test('a window moved by a third of a group keeps every colour and shifts only x', () => {
	const levels = Uint8Array.from({ length: 2 * 400 }, (_level, index) => (index * 37) % 256);
	const bands = bandTable({
		bandCount: 2,
		framesPerSecond: 43.07,
		levels,
		medians: [100, 90],
		minDecibels: -48,
	});
	const groupSeconds = 4 / 43.07;
	const view = { pixelsPerSecond: 10, width: 30 };
	const cell: TintCell = { dynamics: 'onsets', hue: 'spectral' };
	const before = stripOf({ bands, peaks: undefined }, cell, {
		...view,
		startSeconds: 12 * groupSeconds,
	});
	const after = stripOf({ bands, peaks: undefined }, cell, {
		...view,
		startSeconds: (12 + 1 / 3) * groupSeconds,
	});

	expect(before.groupWidth).toBeCloseTo(40 / 43.07, 9);
	expect(after.x).toBeCloseTo(before.x - before.groupWidth / 3, 9);
	expect(after.base).toEqual(before.base);
	expect(after.peaks).toEqual(before.peaks);
	expect(new Set(positionsOf(before.base, before.count)).size).toBeGreaterThan(4);
});

test('rms with no hue source reads the peaks alone, grouped by pairs, and every pixel is opaque', () => {
	const rms = Int16Array.from([1000, 2000, 4000, 8000, 16_000, 0]);
	const peaks: WaveformPeaks = {
		pairsPerSecond: 4,
		rms,
		rmsRange: [2000, 16_000],
		samples: new Int16Array(12),
	};
	const strip = stripOf(
		{ bands: undefined, peaks },
		{ dynamics: 'energy' },
		{ pixelsPerSecond: 4, startSeconds: 0, width: 6 },
	);

	expect(strip.groupWidth).toBe(1);
	expect(positionsOf(strip.base, strip.count)).toEqual([0, 0, 0.33, 0.67, 1, 0]);
	expect(
		strip.base.filter((_channel, index) => index % 4 === 3).every((alpha) => alpha === 255),
	).toBe(true);
});

test('a group of frames takes the mean onset of its frames, and onsets need no medians', () => {
	const frames: Array<[number, number]> = [
		[0, 0],
		[0, 0],
		[0, 0],
		[0, 0],
		[51, 0],
		[51, 0],
		[51, 0],
		[51, 0],
	];
	const bands = bandTable(withoutMedians(twoBands(frames)));
	const sources = { bands, peaks: undefined };
	const strip = stripOf(
		sources,
		{ dynamics: 'onsets' },
		{ pixelsPerSecond: 10, startSeconds: 0, width: 4 },
	);

	// Frame 4 rises 12 dB, a full onset, and frame 5 rises 9 dB, so the group holding both takes their mean
	expect(strip.groupWidth).toBe(1);
	expect(positionsOf(strip.base, strip.count).slice(0, 3)).toEqual([0.15, 0.15, 0.89]);
});

test('a tint that lacks its reference names it, and one with no data names nothing', () => {
	const bands = bandTable(twoBands([[1, 1]]));
	const bare = bandTable(withoutMedians(twoBands([[1, 1]])));
	const peaks: WaveformPeaks = {
		pairsPerSecond: 4,
		rms: new Int16Array(2),
		samples: new Int16Array(4),
	};

	expect(tintReadiness({ hue: 'spectral' }, { bands: bare, peaks: undefined })).toEqual({
		isReady: false,
		missing: 'bands.medians',
	});
	expect(tintReadiness({ dynamics: 'energy', hue: 'spectral' }, { bands, peaks })).toEqual({
		isReady: false,
		missing: 'peaks.rmsRange',
	});
	expect(
		tintReadiness({ dynamics: 'energy' }, { bands, peaks: { ...peaks, rmsRange: [3, 3] } }),
	).toMatchObject({ missing: 'peaks.rmsRange' });
	expect(tintReadiness({ hue: 'spectral' }, { bands: undefined, peaks })).toEqual({
		isReady: false,
		missing: undefined,
	});
	expect(
		tintReadiness(
			{ hue: 'spectral' },
			{ bands: bandTable({ ...twoBands([]), bandCount: 1 }), peaks },
		),
	).toEqual({ isReady: false, missing: undefined });
	expect(
		tintReadiness({ dynamics: 'energy' }, { bands, peaks: { ...peaks, rmsRange: [1, 3] } }),
	).toMatchObject({
		cell: { dynamics: 'energy' },
		grid: { unitCount: 2, unitsPerSecond: 4 },
		isReady: true,
	});
});

test('a spectral energy tint whose peaks carry no rms keeps its hue and drops only the brightness', () => {
	const bands = bandTable(
		twoBands([
			[128, 128],
			[128, 179],
			[179, 128],
		]),
	);
	const peaks: WaveformPeaks = { pairsPerSecond: 20, samples: new Int16Array(12) };
	const view = { ...oneFrameEach, width: 3 };
	const hueAlone = stripOf({ bands, peaks }, { hue: 'spectral' }, view);
	const asked = stripOf({ bands, peaks }, { dynamics: 'energy', hue: 'spectral' }, view);

	expect(tintReadiness({ dynamics: 'energy', hue: 'spectral' }, { bands, peaks })).toMatchObject({
		cell: { hue: 'spectral' },
		isReady: true,
	});
	expect(asked.base).toEqual(hueAlone.base);
	expect(positionsOf(hueAlone.base, hueAlone.count)).toEqual([0.5, 1, 0]);
	expect(
		tintReadiness(
			{ dynamics: 'energy', hue: 'spectral' },
			{ bands, peaks: { ...peaks, rms: new Int16Array(6) } },
		),
	).toEqual({ isReady: false, missing: 'peaks.rmsRange' });
});

test('the peaks zone strip is the base strip moved halfway to the surface, group for group', () => {
	const sources = {
		bands: bandTable(
			twoBands([
				[128, 128],
				[128, 179],
				[179, 128],
			]),
		),
		peaks: undefined,
	};
	const strip = stripOf(
		sources,
		{ hue: 'spectral' },
		{
			...oneFrameEach,
			palette: { ...greyRamp, peaksDepth: 0.5, surfaceLightness: 0.2 },
			width: 3,
		},
	);

	expect(positionsOf(strip.base, strip.count)).toEqual([0.5, 1, 0]);
	expect(positionsOf(strip.peaks, strip.count)).toEqual([0.35, 0.6, 0.1]);
});

test('groups of several frames cover the window and one group past each end, placed by absolute frame', () => {
	const bands = bandTable(
		twoBands(Array.from({ length: 100 }, () => [128, 128] as [number, number])),
	);
	const strip = stripOf(
		{ bands, peaks: undefined },
		{ hue: 'spectral' },
		{ pixelsPerSecond: 5, startSeconds: 1.1, width: 6 },
	);

	// At 20 frames and 5 pixels a second each group holds 4 frames, and the window opens at frame 22
	expect(strip.groupWidth).toBe(1);
	expect(strip.x).toBeCloseTo(-1.5, 9);
	expect(strip.count).toBe(9);
});

test('rms on a frame grid folds every pair inside the frame, and a spectral reading dims by it', () => {
	const frames: Array<[number, number]> = [
		[128, 128],
		[128, 128],
	];
	const peaks: WaveformPeaks = {
		pairsPerSecond: 80,
		rms: Int16Array.from([4000, 4000, 4000, 4000, 1000, 1000, 1000, 16_000]),
		rmsRange: [1000, 16_000],
		samples: new Int16Array(16),
	};
	const strip = stripOf(
		{ bands: bandTable(twoBands(frames)), peaks },
		{ dynamics: 'energy', hue: 'spectral' },
		{ ...oneFrameEach, width: 2 },
	);
	const loud = Math.sqrt((3 * 1000 ** 2 + 16_000 ** 2) / 4);
	const reading = (rms: number): number => Math.log(rms / 1000) / Math.log(16);

	const [quiet, loudest] = positionsOf(strip.base, strip.count);

	// A stored pixel keeps lightness to about a hundredth
	expect(quiet).toBeCloseTo(0.5 * (0.55 + 0.45 * reading(4000)), 1.7);
	expect(loudest).toBeCloseTo(0.5 * (0.55 + 0.45 * reading(loud)), 1.7);
});

test('smoothing at the start of the track averages only the frames that exist', () => {
	const frames: Array<[number, number]> = [
		[128, 179],
		[128, 128],
		[128, 128],
		[128, 128],
	];
	const strip = stripOf(
		{ bands: bandTable(twoBands(frames)), peaks: undefined },
		{ hue: 'spectral' },
		{ ...oneFrameEach, smoothingMs: 150, width: 3 },
	);

	expect(strip.x).toBe(0);
	expect(positionsOf(strip.base, strip.count)).toEqual([0.75, 0.67, 0.5, 0.5]);
});

test('an onset in any band counts, not only the lowest', () => {
	const frames: Array<[number, number]> = [
		[0, 0],
		[0, 0],
		[0, 0],
		[0, 0],
		[0, 51],
	];
	const bands = bandTable(withoutMedians(twoBands(frames)));
	const strip = stripOf(
		{ bands, peaks: undefined },
		{ dynamics: 'onsets' },
		{ ...oneFrameEach, width: 5 },
	);

	expect(positionsOf(strip.base, strip.count).at(-1)).toBe(1);
});

test('energy needs peaks with rms, and a strip needs a rate and a window inside the track', () => {
	const bands = bandTable(twoBands([[128, 128]]));
	const peaks: WaveformPeaks = { pairsPerSecond: 4, rmsRange: [1, 3], samples: new Int16Array(4) };
	const tint = preparedTint({ bands, peaks: undefined }, { hue: 'spectral' });

	expect(tintReadiness({ dynamics: 'energy' }, { bands, peaks: undefined })).toEqual({
		isReady: false,
		missing: undefined,
	});
	expect(tintReadiness({ dynamics: 'energy' }, { bands, peaks })).toEqual({
		isReady: false,
		missing: undefined,
	});
	expect(tint.stripFor({ ...oneFrameEach, pixelsPerSecond: 0, width: 4 })).toBeUndefined();
	expect(tint.stripFor({ ...oneFrameEach, startSeconds: 60, width: 4 })).toBeUndefined();
});

test('one smoothing time holds at every zoom, and a pair meets on a log scale between the zoom bounds', () => {
	const range = { max: 320, min: 20 };

	expect(smoothingAt([150], { ...range, zoom: 20 })).toBeCloseTo(0.15, 9);
	expect(smoothingAt([150], { ...range, zoom: 320 })).toBeCloseTo(0.15, 9);
	expect(smoothingAt([2000, 50], { ...range, zoom: 20 })).toBeCloseTo(2, 9);
	expect(smoothingAt([2000, 50], { ...range, zoom: 80 })).toBeCloseTo(Math.sqrt(2 * 0.05), 9);
	expect(smoothingAt([2000, 50], { ...range, zoom: 320 })).toBeCloseTo(0.05, 9);
	expect(smoothingAt([2000, 50], { ...range, zoom: 640 })).toBeCloseTo(0.05, 9);
	expect(smoothingAt([2000, 0], { ...range, zoom: 80 })).toBeCloseTo(Math.sqrt(2 * 0.001), 9);
	expect(smoothingAt([2000, 50], { max: 20, min: 20, zoom: 20 })).toBeCloseTo(0.05, 9);
	expect(smoothingAt([], { ...range, zoom: 80 })).toBe(0);
});

test('with a hue, onset brightness averages over the hue window; alone, onsets keep each group their own', () => {
	const frames: Array<[number, number]> = [
		[0, 0],
		[0, 0],
		[0, 0],
		[0, 0],
		[51, 51],
		[0, 0],
		[0, 0],
	];
	const sources = { bands: bandTable(twoBands(frames)), peaks: undefined };
	const view = { ...oneFrameEach, smoothingMs: 150, width: 7 };
	const brightened = stripOf(sources, { dynamics: 'onsets', hue: 'spectral' }, view);
	const alone = stripOf(sources, { dynamics: 'onsets' }, view);
	const positions = positionsOf(brightened.base, brightened.count);

	// The two bands rise together, so the hue stays at the middle of the palette and only the brightness moves
	for (const [frame, onset] of [
		[2, 0],
		[3, 1 / 3],
		[4, 1 / 3],
		[5, 1 / 3],
		[6, 0],
	] as const) {
		expect(positions[frame]).toBeCloseTo(0.5 * (0.68 + 0.4 * onset), 1.7);
	}
	expect(positionsOf(alone.base, alone.count).slice(3, 7)).toEqual([0.15, 1, 0.15, 0.15]);
});

test('with a hue, energy brightness folds the rms power across the hue window', () => {
	const peaks: WaveformPeaks = {
		pairsPerSecond: 80,
		rms: Int16Array.from([1000, 4000, 16_000].flatMap((level) => [level, level, level, level])),
		rmsRange: [1000, 16_000],
		samples: new Int16Array(24),
	};
	const sources = {
		bands: bandTable(
			twoBands([
				[128, 128],
				[128, 128],
				[128, 128],
			]),
		),
		peaks,
	};
	const cell: TintCell = { dynamics: 'energy', hue: 'spectral' };
	const lit = (rms: number): number => 0.5 * (0.55 + 0.45 * (Math.log(rms / 1000) / Math.log(16)));
	const sharp = stripOf(sources, cell, { ...oneFrameEach, width: 3 });
	const smooth = stripOf(sources, cell, { ...oneFrameEach, smoothingMs: 150, width: 3 });

	expect(positionsOf(sharp.base, sharp.count)[1]).toBeCloseTo(lit(4000), 1.7);
	expect(positionsOf(smooth.base, smooth.count)[1]).toBeCloseTo(
		lit(Math.sqrt((1000 ** 2 + 4000 ** 2 + 16_000 ** 2) / 3)),
		1.7,
	);
});

test('an onset edge stops the hue window at a hit, so neither side takes the other colour', () => {
	const frames: Array<[number, number]> = [
		...Array.from({ length: 4 }, (): [number, number] => [179, 128]),
		...Array.from({ length: 4 }, (): [number, number] => [128, 230]),
	];
	const sources = { bands: bandTable(twoBands(frames)), peaks: undefined };
	const view = { ...oneFrameEach, smoothingMs: 300, width: 8 };
	const blended = stripOf(sources, { hue: 'spectral' }, view);
	const edged = stripOf(sources, { hue: 'spectral' }, { ...view, onsetEdge: 0.6 });

	// The highs jump 24 dB at frame 4 and keep rising over the mean of the frames before for two more
	expect(positionsOf(blended.base, blended.count)[3]).toBeGreaterThan(0.2);
	expect(positionsOf(edged.base, edged.count)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
});

test('a smoothing pair blends the hues across a hit at zoom-min and keeps them apart at zoom-max', () => {
	const frames: Array<[number, number]> = [
		...Array.from({ length: 4 }, (): [number, number] => [179, 128]),
		...Array.from({ length: 4 }, (): [number, number] => [128, 230]),
	];
	const ready = readyOf(
		{ bands: bandTable(twoBands(frames)), peaks: undefined },
		{ hue: 'spectral' },
	);
	const tinter = createWaveformTinter();
	const positionsAt = (zoom: number): Array<number> => {
		const strip = tinter
			.prepare(ready, {
				...inputsOf({ onsetEdge: 0.6 }),
				range: { ...zoomRange, zoom },
				tintSmoothing: [2000, 50],
			})
			?.stripFor({ ...oneFrameEach, width: 8 });
		assert(strip, 'The tint drew no strip');

		return positionsOf(strip.base, strip.count);
	};

	expect(positionsAt(zoomRange.min)).toEqual(Array.from({ length: 8 }, () => 0.75));
	expect(positionsAt(zoomRange.max)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
});

test('a tinter reuses its table for the same palette object, cell, steps and depth, and rebuilds when any changes', () => {
	const sources = {
		bands: bandTable(
			twoBands([
				[128, 128],
				[128, 179],
				[179, 128],
			]),
		),
		peaks: undefined,
	};
	const spectral = readyOf(sources, { hue: 'spectral' });
	const reversed = { ...greyRamp, stops: greyRamp.stops.toReversed() };
	const drawnBy = (
		tinter: WaveformTinter,
		ready: TintReady,
		inputs: WaveformTintInputs,
	): Array<number> => {
		const strip = tinter.prepare(ready, inputs)?.stripFor({ ...oneFrameEach, width: 3 });
		assert(strip, 'The tint drew no strip');

		return positionsOf(strip.base, strip.count);
	};
	const redrawn = (ready: TintReady, change: Partial<WaveformTintInputs>): Array<number> => {
		const palette = { ...greyRamp };
		const tinter = createWaveformTinter();

		drawnBy(tinter, spectral, inputsOf({ palette }));
		palette.stops = reversed.stops;

		return drawnBy(tinter, ready, { ...inputsOf({ palette }), ...change });
	};
	const fresh = (ready: TintReady, change: Partial<WaveformTintInputs>): Array<number> =>
		drawnBy(createWaveformTinter(), ready, { ...inputsOf({ palette: reversed }), ...change });
	const changes: Array<[TintReady, Partial<WaveformTintInputs>]> = [
		[spectral, { palette: { ...reversed } }],
		[spectral, { tintSteps: 2 }],
		[spectral, { peaksDepth: 0.5 }],
		[readyOf(sources, { hue: 'centroid' }), {}],
		[readyOf(sources, { dynamics: 'onsets', hue: 'spectral' }), {}],
	];

	expect(redrawn(spectral, {})).toEqual(drawnBy(createWaveformTinter(), spectral, inputsOf({})));
	for (const [ready, change] of changes)
		expect(redrawn(ready, change)).toEqual(fresh(ready, change));
});

test('with a smoothing pair the onset edge is off at zoom-min and whole at zoom-max', () => {
	const range = { max: 320, min: 20 };

	expect(onsetEdgeAt(0.4, [150], { ...range, zoom: 20 })).toBe(0.4);
	expect(onsetEdgeAt(0.4, [2000, 50], { ...range, zoom: 20 })).toBeGreaterThan(1);
	expect(onsetEdgeAt(0.4, [2000, 50], { ...range, zoom: 80 })).toBeLessThan(1);
	expect(onsetEdgeAt(0.4, [2000, 50], { ...range, zoom: 80 })).toBeGreaterThan(0.4);
	expect(onsetEdgeAt(0.4, [2000, 50], { ...range, zoom: 320 })).toBeCloseTo(0.4, 9);
	expect(onsetEdgeAt(0, [2000, 50], { ...range, zoom: 320 })).toBe(0);
});

test('a centroid hue weighs every band by its lead over its median, so the middle band counts', () => {
	const bands = bandTable({
		bandCount: 3,
		framesPerSecond: 20,
		levels: Uint8Array.from([179, 179, 128, 128, 179, 128, 128, 128, 179]),
		medians: [128, 128, 128],
		minDecibels: -60,
	});
	const view = { ...oneFrameEach, width: 3 };
	const centroid = stripOf({ bands, peaks: undefined }, { hue: 'centroid' }, view);
	const spectral = stripOf({ bands, peaks: undefined }, { hue: 'spectral' }, view);
	const [lowAndMiddle, middle, high] = positionsOf(centroid.base, centroid.count);

	// A 12 dB lead at a sensitivity of 12 weighs ten times a band at its median
	expect(lowAndMiddle).toBeCloseTo(12 / 21 / 2, 1.7);
	expect(middle).toBeCloseTo(0.5, 1.7);
	expect(high).toBeCloseTo(21 / 12 / 2, 1.7);
	expect(positionsOf(spectral.base, spectral.count)).toEqual([0, 0.5, 1]);
});
