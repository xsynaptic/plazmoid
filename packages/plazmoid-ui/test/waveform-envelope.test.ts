import { fc, test } from '@fast-check/vitest';
import { assert, expect, vi } from 'vitest';

import type { WaveformPeaks } from '#lib/waveform-buckets.ts';
import type { EnvelopeRequest, PlacedEnvelope } from '#lib/waveform-envelope.ts';

import { createEnvelopeCache } from '#lib/waveform-envelope.ts';

let traced = 0;

class RecordedPath {
	readonly points: Array<[number, number]> = [];

	closePath(): void {
		this.points.push(...this.points.slice(0, 1));
	}

	lineTo(x: number, y: number): void {
		traced += 1;
		this.points.push([x, y]);
	}

	moveTo(x: number, y: number): void {
		traced += 1;
		this.points.push([x, y]);
	}

	quadraticCurveTo(...[controlX, controlY, x, y]: [number, number, number, number]): void {
		traced += 1;
		this.points.push([controlX, controlY], [x, y]);
	}
}

const pairsPerSecond = 100;

function peaksOf(extremes: ReadonlyArray<number>): WaveformPeaks {
	return { fullScale: 128, pairsPerSecond, samples: Int8Array.from(extremes) };
}

function requestAt(startSeconds: number, shape: Partial<EnvelopeRequest> = {}): EnvelopeRequest {
	return {
		height: 96,
		isCurved: false,
		pixelsPerSecond: 140,
		spreadMs: 0,
		startSeconds,
		width: 280,
		windowWidth: 280,
		...shape,
	};
}

function pointsOf(path: Path2D | undefined): ReadonlyArray<[number, number]> {
	assert(path instanceof RecordedPath, 'The path was not recorded');

	return path.points;
}

function tracedBy(place: () => unknown): number {
	const before = traced;

	place();

	return traced - before;
}

const longPeaks = peaksOf(
	Array.from({ length: 6000 }, (_extreme, index) => ((index * 37) % 255) - 128),
);

test.prop([
	fc.record({
		extremes: fc.array(fc.integer({ max: 127, min: -128 }), { maxLength: 4000, minLength: 4000 }),
		isCurved: fc.boolean(),
		move: fc.double({ max: 0.499, min: -0.249, noNaN: true }),
		pixelsPerSecond: fc.constantFrom(37, 140, 333),
		startSeconds: fc.double({ max: 14, min: 2, noNaN: true }),
	}),
])(
	'a path built at one start and moved inside its span lands every point where a fresh build puts it',
	({ extremes, isCurved, move, pixelsPerSecond, startSeconds }) => {
		vi.stubGlobal('Path2D', RecordedPath);

		const peaks = peaksOf(extremes);
		const shape = { isCurved, pixelsPerSecond };
		const movedTo = startSeconds + (move * 280) / pixelsPerSecond;
		const cache = createEnvelopeCache();

		cache.place(peaks, requestAt(startSeconds, shape));

		let moved: PlacedEnvelope | undefined;

		expect(
			tracedBy(() => {
				moved = cache.place(peaks, requestAt(movedTo, shape));
			}),
		).toBe(0);

		const shiftPx = moved?.shiftPx ?? NaN;
		const shifted = pointsOf(moved?.wave)
			.map(([x, y]): [number, number] => [x + shiftPx, y])
			.toSorted(([first], [second]) => first - second);
		const fresh = pointsOf(createEnvelopeCache().place(peaks, requestAt(movedTo, shape))?.wave);

		// Both paths run past the view at each end, so the comparison below is never empty
		for (const path of [shifted, fresh]) {
			expect(Math.min(...path.map(([x]) => x))).toBeLessThan(0);
			expect(Math.max(...path.map(([x]) => x))).toBeGreaterThan(280);
		}

		const inView = fresh.filter(([x]) => x >= 0 && x <= 280);

		for (const [x, y] of inView) {
			const near = shifted.filter(([shiftedX]) => Math.abs(shiftedX - x) < 1e-6);

			expect(near.map(([, nearY]) => nearY)).toContain(y);
		}
	},
);

test('a window keeps its paths until it runs half a window ahead or a quarter behind', () => {
	vi.stubGlobal('Path2D', RecordedPath);

	// 280 px at 140 px/s is a 2 s window
	const ahead = createEnvelopeCache();
	const behind = createEnvelopeCache();

	ahead.place(longPeaks, requestAt(10));
	behind.place(longPeaks, requestAt(10));
	expect(tracedBy(() => ahead.place(longPeaks, requestAt(10.95)))).toBe(0);
	expect(ahead.place(longPeaks, requestAt(10.95))?.shiftPx).toBeCloseTo(-133, 9);
	expect(tracedBy(() => ahead.place(longPeaks, requestAt(11.05)))).toBeGreaterThan(0);
	expect(tracedBy(() => behind.place(longPeaks, requestAt(9.55)))).toBe(0);
	expect(tracedBy(() => behind.place(longPeaks, requestAt(9.45)))).toBeGreaterThan(0);
});

test('anything that reshapes the outline builds it again, and so does a clear', () => {
	vi.stubGlobal('Path2D', RecordedPath);

	const changes: Array<[string, WaveformPeaks, Partial<EnvelopeRequest>]> = [
		['the same data in a new object', { ...longPeaks }, {}],
		['zoom', longPeaks, { pixelsPerSecond: 150 }],
		['height', longPeaks, { height: 120 }],
		['spread', longPeaks, { spreadMs: 40 }],
		['curve', longPeaks, { isCurved: true }],
	];

	for (const [change, peaks, shape] of changes) {
		const cache = createEnvelopeCache();

		cache.place(longPeaks, requestAt(10));
		expect(
			tracedBy(() => cache.place(peaks, requestAt(10.1, shape))),
			change,
		).toBeGreaterThan(0);
	}

	const cleared = createEnvelopeCache();

	cleared.place(longPeaks, requestAt(10));
	cleared.clear();
	expect(tracedBy(() => cleared.place(longPeaks, requestAt(10)))).toBeGreaterThan(0);
});

test('kept paths keep their body, and paths with no body stay without', () => {
	vi.stubGlobal('Path2D', RecordedPath);

	const withBody = createEnvelopeCache();
	const withoutBody = createEnvelopeCache();
	const loud = { ...longPeaks, rms: new Int8Array(3000).fill(20) };
	const body = withBody.place(loud, requestAt(10))?.body;

	withoutBody.place(longPeaks, requestAt(10));
	expect(body).toBeDefined();
	expect(withBody.place(loud, requestAt(10.5))).toMatchObject({ body, shiftPx: -70 });
	expect(withoutBody.place(longPeaks, requestAt(10.5))?.body).toBeUndefined();
});

test('no peaks, or peaks with no rate, place nothing', () => {
	vi.stubGlobal('Path2D', RecordedPath);

	const cache = createEnvelopeCache();

	expect(cache.place(undefined, requestAt(10))).toBeUndefined();
	expect(cache.place({ ...longPeaks, pairsPerSecond: 0 }, requestAt(10))).toBeUndefined();
});

// One pair a pixel from 1 s on, so pair 100 sits at x 0; 96 px tall, so a full peak reaches 45.12 px from the center
function pairPeaks(rms?: Int8Array): WaveformPeaks {
	const samples = new Int8Array(400);

	samples.set([-32, 64, 0, 0, -32, 64], 200);

	return { fullScale: 128, pairsPerSecond, samples, ...(rms ? { rms } : {}) };
}

function pointsAt(path: Path2D | undefined, x: number): Array<number> {
	return pointsOf(path)
		.filter(([pointX]) => Math.abs(pointX - x) < 1e-9)
		.map(([, y]) => Math.round(y * 100) / 100);
}

test('the outline reaches each high above the center and each low below it, and a curve passes between them', () => {
	vi.stubGlobal('Path2D', RecordedPath);

	const shape = { pixelsPerSecond: 100, width: 4, windowWidth: 4 };
	const straight = createEnvelopeCache().place(pairPeaks(), requestAt(1, shape));
	const curved = createEnvelopeCache().place(
		pairPeaks(),
		requestAt(1, { ...shape, isCurved: true }),
	);

	expect(pointsAt(straight?.wave, 0)).toEqual(expect.arrayContaining([25.44, 59.28]));
	expect(straight?.body).toBeUndefined();
	// The curve leaves each bucket's high for the midpoint to the next, silent pair 101
	const highs = pointsOf(curved?.wave).map(([x, y]) => `${String(x)},${y.toFixed(2)}`);

	expect(highs[highs.indexOf('0,25.44') + 1]).toBe('0.5,36.72');
	expect(pointsAt(curved?.wave, 0.5)).toEqual(expect.arrayContaining([36.72, 53.64]));
});

test('the body sits inside the peaks at the RMS, and runs past the wave where a pair has none or reaches its peaks', () => {
	vi.stubGlobal('Path2D', RecordedPath);

	const rms = new Int8Array(103);

	rms[100] = 16;
	// Louder than its peaks, so the body would lie exactly on the wave's edge and leave a rim
	rms[102] = 80;

	const placed = createEnvelopeCache().place(
		pairPeaks(rms),
		requestAt(1, { pixelsPerSecond: 100, width: 4, windowWidth: 4 }),
	);

	expect(pointsAt(placed?.body, 0)).toEqual(expect.arrayContaining([42.36, 53.64]));
	expect(pointsAt(placed?.body, 1)).toEqual(expect.arrayContaining([-42.24, 138.24]));
	expect(pointsAt(placed?.body, 2)).toEqual(expect.arrayContaining([-42.24, 138.24]));
});
