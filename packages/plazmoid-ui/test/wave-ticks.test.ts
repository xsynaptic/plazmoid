import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';

import type { TickRequest } from '#lib/wave-ticks.ts';

import { layTicks, waveTicks } from '#lib/wave-ticks.ts';

const runs = { numRuns: 2000 };

const fraction = fc.constantFrom(-0.3, 0, 0.13, 0.5, 0.77, 1, 1.4);

const anyRequest = fc
	.record(
		{
			duration: fc.constantFrom(0, 0.5, 3, 9, 61, 360, 4200),
			gapPx: fc.constantFrom(0, 3, 12.5, 24),
			hasView: fc.boolean(),
			majorSeconds: fc.constantFrom(0, -10, NaN, Infinity, 1, 2.5, 10, 30, 60),
			min: fc.constantFrom(-7.5, 0, 3, 12.25, 100),
			minorSeconds: fc.constantFrom(0, -1, NaN, 0.1, 0.25, 1, 4, 10),
			pixelsPerSecond: fc.constantFrom(0, 0.08, 0.9, 2, 70, 280),
			viewFrom: fraction,
			viewWidth: fc.constantFrom(0, 0.05, 0.3, 1),
		},
		{ noNullPrototype: true },
	)
	.map(({ duration, hasView, min, viewFrom, viewWidth, ...rest }): TickRequest => {
		const range = [min, min + duration] as const;
		const from = min + viewFrom * duration;

		return hasView
			? { ...rest, range, view: [from, from + viewWidth * duration] }
			: { ...rest, range };
	});

const slack = 1e-9;

function spanOf({ range, view = range }: TickRequest): [number, number] {
	return [Math.max(range[0], view[0]), Math.min(range[1], view[1])];
}

function isValid(interval: number): boolean {
	return Number.isFinite(interval) && interval > 0;
}

function isRoomy(interval: number, request: TickRequest): boolean {
	return isValid(interval) && interval * request.pixelsPerSecond >= Math.max(1, request.gapPx);
}

function isWholeTimes(at: number, interval: number): boolean {
	return Math.round(at / interval) * interval === at;
}

test.prop([anyRequest], runs)(
	'each tick is its interval times a whole number, in the track’s own time',
	(request) => {
		const { major, minor } = waveTicks(request);

		expect(minor.filter((at) => !isWholeTimes(at, request.minorSeconds))).toEqual([]);
		expect(major.filter((at) => !isWholeTimes(at, request.majorSeconds))).toEqual([]);
	},
);

test.prop([anyRequest], runs)(
	'ticks rise and sit strictly inside the range, within the view',
	(request) => {
		const [low, high] = request.range;
		const [from, to] = spanOf(request);
		const { major, minor } = waveTicks(request);

		for (const tier of [major, minor]) {
			expect(tier).toEqual(tier.toSorted((first, second) => first - second));
			expect(
				tier.filter((at) => !(at > low && at < high && at >= from - slack && at <= to + slack)),
			).toEqual([]);
		}
	},
);

function sharedTimes(minor: ReadonlyArray<number>, major: ReadonlyArray<number>): Array<number> {
	const majors = major.toSorted((first, second) => first - second);
	const minors = minor.toSorted((first, second) => first - second);
	const shared: Array<number> = [];
	let index = 0;

	for (const at of minors) {
		while (index < majors.length && (majors[index] ?? 0) <= at - 1e-6) index += 1;
		if (index < majors.length && Math.abs((majors[index] ?? 0) - at) < 1e-6) shared.push(at);
	}

	return shared;
}

test.prop([anyRequest], runs)('no minor tick shares a time with a major tick', (request) => {
	const { major, minor } = waveTicks(request);

	expect(sharedTimes(minor, major)).toEqual([]);
});

test.prop([anyRequest], runs)(
	'a crowded or invalid tier is empty, whatever the other does',
	(request) => {
		const { major, minor } = waveTicks(request);

		if (!isRoomy(request.minorSeconds, request)) expect(minor).toEqual([]);
		if (!isRoomy(request.majorSeconds, request)) expect(major).toEqual([]);
	},
);

function isMultiple(at: number, interval: number): boolean {
	return Math.abs(at / interval - Math.round(at / interval)) < 1e-6;
}

function stepsOf(times: ReadonlyArray<number>): Array<number> {
	return times.slice(1).map((at, index) => at - (times[index] ?? 0));
}

test.prop([anyRequest], runs)(
	'a roomy tier, with the majors that replace its ticks, covers every multiple in the span',
	(request) => {
		const { major, minor } = waveTicks(request);
		const [from, to] = spanOf(request);
		const tiers = [
			{ interval: request.minorSeconds, times: minor },
			{ interval: request.majorSeconds, times: major },
		];

		for (const { interval, times } of tiers) {
			if (!isRoomy(interval, request) || !(to > from)) continue;

			const covered = [
				...new Set([...times, ...major.filter((at) => isMultiple(at, interval))]),
			].toSorted((first, second) => first - second);

			expect(
				stepsOf(covered).filter((step) => !(Math.abs(step - interval) < 10 ** -6 / 2)),
			).toEqual([]);
			expect(stepsOf([from, ...covered, to]).filter((step) => !(step <= interval + 1e-6))).toEqual(
				[],
			);
		}
	},
);

test('ticks fall on the track’s clock when min is off 0', () => {
	const ticks = waveTicks({
		gapPx: 0,
		majorSeconds: 60,
		minorSeconds: 10,
		pixelsPerSecond: 5,
		range: [3, 125],
	});

	expect(ticks).toEqual({ major: [60, 120], minor: [10, 20, 30, 40, 50, 70, 80, 90, 100, 110] });
});

test('a major interval need not be a multiple of the minor', () => {
	const ticks = waveTicks({
		gapPx: 0,
		majorSeconds: 10,
		minorSeconds: 4,
		pixelsPerSecond: 5,
		range: [0, 41],
	});

	expect(ticks).toEqual({ major: [10, 20, 30, 40], minor: [4, 8, 12, 16, 24, 28, 32, 36] });
});

test('neither end of the range takes a tick, even when floating error overshoots it', () => {
	const { minor } = waveTicks({
		gapPx: 0,
		majorSeconds: 0,
		minorSeconds: 0.1,
		pixelsPerSecond: 100,
		range: [0, 3],
	});

	expect(minor).toHaveLength(29);
	expect(minor.at(-1)).toBeCloseTo(2.9, 9);
});

test('the gap hides each tier on its own spacing', () => {
	const request = { majorSeconds: 60, minorSeconds: 10, range: [0, 600] as const };

	expect(waveTicks({ ...request, gapPx: 24, pixelsPerSecond: 2 }).minor).toEqual([]);
	expect(waveTicks({ ...request, gapPx: 24, pixelsPerSecond: 2 }).major).toHaveLength(9);
	expect(waveTicks({ ...request, gapPx: 20, pixelsPerSecond: 2 }).minor).toHaveLength(50);
});

test('a major tier of 0s leaves every minor tick in place', () => {
	const ticks = waveTicks({
		gapPx: 0,
		majorSeconds: 0,
		minorSeconds: 10,
		pixelsPerSecond: 5,
		range: [0, 65],
	});

	expect(ticks).toEqual({ major: [], minor: [10, 20, 30, 40, 50, 60] });
});

test('a view limits the ticks to the window and keeps one on its edges', () => {
	const ticks = waveTicks({
		gapPx: 0,
		majorSeconds: 10,
		minorSeconds: 1,
		pixelsPerSecond: 70,
		range: [-2, 600],
		view: [8, 12],
	});

	expect(ticks).toEqual({ major: [10], minor: [8, 9, 11, 12] });
});

function tokens(
	ticks: string,
	{ gap = 0, major = 20, minor = 10 } = {},
): Parameters<typeof layTicks>[0] {
	return {
		keywords: { ticks },
		lengths: { tickGap: gap, tickMajorLength: major, tickMinorLength: minor },
		times: { tickMajorInterval: [10_000], tickMinorInterval: [4000] },
	};
}

function rects(laid: ReturnType<typeof layTicks>): Record<string, Array<Array<number>>> {
	return Object.fromEntries(
		laid.map(({ tier, trace }) => {
			const traced: Array<Array<number>> = [];

			trace({
				rect: (...rect: Array<number>) => {
					traced.push(rect);
				},
			});

			return [tier, traced];
		}),
	);
}

const canvas = {
	dpr: 2,
	height: 50,
	isSnapped: false,
	origin: 0,
	pixelsPerSecond: 2.5,
	range: [0, 21] as const,
};

test('lengths scale to device px and draw from each edge the placement names, centered on a line of whole device px', () => {
	expect(rects(layTicks(tokens('both'), canvas))).toEqual({
		major: [
			[24, 0, 2, 40],
			[24, 10, 2, 40],
			[49, 0, 2, 40],
			[49, 10, 2, 40],
		],
		minor: [
			[9, 0, 2, 20],
			[9, 30, 2, 20],
			[19, 0, 2, 20],
			[19, 30, 2, 20],
			[29, 0, 2, 20],
			[29, 30, 2, 20],
			[39, 0, 2, 20],
			[39, 30, 2, 20],
		],
	});
	expect(rects(layTicks(tokens('top'), canvas)).major).toEqual([
		[24, 0, 2, 40],
		[49, 0, 2, 40],
	]);
});

test('placement none lays nothing, and a tier of no length or no ticks is dropped', () => {
	expect(layTicks(tokens('none'), canvas)).toEqual([]);
	expect(layTicks(tokens('bottom', { major: 0 }), canvas).map(({ tier }) => tier)).toEqual([
		'minor',
	]);
	expect(layTicks(tokens('bottom'), { ...canvas, range: [0, 9] }).map(({ tier }) => tier)).toEqual([
		'minor',
	]);
});

test('a snapped canvas rounds each left edge from its origin', () => {
	const laid = layTicks(tokens('top'), {
		...canvas,
		isSnapped: true,
		origin: 0.3,
		pixelsPerSecond: 3.3,
	});

	expect(rects(laid).minor?.map(([left]) => left)).toEqual([11, 24, 38, 51]);
});

test('a view widens by half a line and no further, so a tick just past its edge still lays', () => {
	const laid = layTicks(tokens('top'), { ...canvas, range: [0, 100], view: [10.2, 18.8] });

	expect(rects(laid).major?.map(([left]) => left)).toEqual([24]);
});

test('the gap is in CSS px, measured against spacing in device px', () => {
	const laid = layTicks(tokens('top', { gap: 6 }), canvas);

	expect(laid.map(({ tier }) => tier)).toEqual(['major']);
});
