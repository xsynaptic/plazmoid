import { assert, expect, test } from 'vitest';

import type { WaveformBands } from '#lib/band-levels.ts';

import { bandTable, centroidOf } from '#lib/band-levels.ts';

function twoBands(frames: Array<[number, number]>, medians = [128, 128]): WaveformBands {
	return {
		bandCount: 2,
		framesPerSecond: 20,
		levels: Uint8Array.from(frames.flat()),
		medians,
		minDecibels: -60,
	};
}

test('medians shorter than the band count are no medians, and linear levels read in decibels', () => {
	const short = bandTable({ ...twoBands([[1, 1]]), medians: [1] });
	const linear = bandTable({
		bandCount: 1,
		framesPerSecond: 10,
		levels: new Float32Array([0.5, 0]),
	});

	expect(short?.medians).toBeUndefined();
	expect(linear?.decibelsOf(0.5)).toBeCloseTo(-6.02, 2);
	expect(linear?.decibelsOf(0)).toBe(-120);
	expect(bandTable({ ...twoBands([]), framesPerSecond: 0 })).toBeUndefined();
});

test('a full scale the host sets reads levels against it, and a band count that cannot be read is no table', () => {
	const tenBit = bandTable({
		bandCount: 1,
		framesPerSecond: 10,
		fullScale: 1000,
		levels: new Uint16Array(2),
	});

	expect(tenBit?.decibelsOf(500)).toBeCloseTo(-6.02, 2);
	expect(tenBit?.decibelsOf(2000)).toBe(0);
	expect(bandTable({ ...twoBands([]), bandCount: 0 })).toBeUndefined();
	expect(bandTable({ ...twoBands([]), bandCount: 1.5 })).toBeUndefined();
	expect(bandTable(undefined)).toBeUndefined();
});

test('a centroid over two bands is the share of the weight on the highs, a sensitivity of 0 reads the middle, and a tiny one the leader', () => {
	const bands = bandTable(twoBands([[179, 128]]));
	const leading = bandTable(twoBands([[230, 128]]));
	assert(bands && leading);

	// A 24 dB lead at a sensitivity of 0.05 is ten to the 480th, past what a double holds
	expect(centroidOf(bands, 0, 12)).toBeCloseTo(1 / 11, 9);
	expect(centroidOf(bands, 0, 0)).toBe(0.5);
	expect(centroidOf(leading, 0, 0.05)).toBe(0);
});
