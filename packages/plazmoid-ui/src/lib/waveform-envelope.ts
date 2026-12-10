import type { Milliseconds } from '#lib/units.ts';
import type { WaveformPeaks } from '#lib/waveform-buckets.ts';

import { waveformBuckets } from '#lib/waveform-buckets.ts';

/** In the wave's own seconds, so an adjacent wave asks from its own start */
export interface EnvelopeRequest {
	height: number;
	isCurved: boolean;
	pixelsPerSecond: number;
	spreadMs: Milliseconds;
	startSeconds: number;
	width: number;
	windowWidth: number;
}

interface EnvelopeSpan {
	anchorSeconds: number;
	reach: [number, number];
}

interface BuiltEnvelope extends EnvelopeSpan {
	body: Path2D | undefined;
	peaks: WaveformPeaks;
	request: EnvelopeRequest;
	wave: Path2D | undefined;
}

export interface EnvelopeCache {
	clear: () => void;
	place: (peaks: undefined | WaveformPeaks, request: EnvelopeRequest) => PlacedEnvelope | undefined;
}

/** Painted under a translate of `shiftPx` */
export interface PlacedEnvelope {
	body: Path2D | undefined;
	shiftPx: number;
	wave: Path2D;
}

const amplitudeMargin = 0.94;
const pastTheWave = 2;

// Margins in canvas widths; playback runs ahead, a drag or a key scrub runs back
const aheadWindows = 0.5;
const behindWindows = 0.25;

function trace(path: Path2D, points: ReadonlyArray<[number, number]>, isCurved: boolean): void {
	if (!isCurved) {
		for (const [x, y] of points) path.lineTo(x, y);
		return;
	}

	for (const [index, [x, y]] of points.entries()) {
		const [nextX, nextY] = points[index + 1] ?? [x, y];

		path.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
	}
}

function outline(
	buckets: ReadonlyArray<{ high: number; low: number; x: number }>,
	[center, amplitudePx, isCurved]: [number, number, boolean],
): Path2D {
	const path = new Path2D();
	const [first] = buckets;
	if (!first) return path;

	path.moveTo(first.x, center);
	trace(
		path,
		buckets.map(({ high, x }) => [x, center - high * amplitudePx]),
		isCurved,
	);
	trace(
		path,
		buckets.toReversed().map(({ low, x }) => [x, center - low * amplitudePx]),
		isCurved,
	);
	path.closePath();

	return path;
}

function envelopeSpan(request: EnvelopeRequest): EnvelopeSpan {
	const { pixelsPerSecond, startSeconds, width, windowWidth } = request;

	return {
		anchorSeconds: startSeconds,
		reach: [
			startSeconds - (behindWindows * windowWidth) / pixelsPerSecond,
			startSeconds + (width + aheadWindows * windowWidth) / pixelsPerSecond,
		],
	};
}

function isSameShape(
	built: BuiltEnvelope,
	peaks: WaveformPeaks,
	request: EnvelopeRequest,
): boolean {
	const shape = built.request;

	return (
		built.peaks === peaks &&
		shape.pixelsPerSecond === request.pixelsPerSecond &&
		shape.height === request.height &&
		shape.spreadMs === request.spreadMs &&
		shape.isCurved === request.isCurved
	);
}

function isCovered({ reach }: EnvelopeSpan, request: EnvelopeRequest): boolean {
	const [from, to] = reach;
	const { pixelsPerSecond, startSeconds, width } = request;

	return startSeconds >= from && startSeconds + width / pixelsPerSecond <= to;
}

function build(peaks: WaveformPeaks, request: EnvelopeRequest): BuiltEnvelope {
	const span = envelopeSpan(request);
	const [from, to] = span.reach;
	const buckets = waveformBuckets(
		peaks,
		{
			anchorSeconds: span.anchorSeconds,
			pixelsPerSecond: request.pixelsPerSecond,
			startSeconds: from,
			width: (to - from) * request.pixelsPerSecond,
		},
		request.spreadMs,
	);
	if (buckets.length === 0) return { ...span, body: undefined, peaks, request, wave: undefined };

	const center = request.height / 2;
	const scale: [number, number, boolean] = [center, center * amplitudeMargin, request.isCurved];
	// Where the body meets the wave's edge it runs past it, or the edge keeps a rim of the peaks colour
	const body = buckets.some((bucket) => bucket.body)
		? outline(
				buckets.map(({ body: zone, high, low, x }) => ({
					high: zone && zone.high < high ? zone.high : pastTheWave,
					low: zone && zone.low > low ? zone.low : -pastTheWave,
					x,
				})),
				scale,
			)
		: undefined;

	return { ...span, body, peaks, request, wave: outline(buckets, scale) };
}

function isKept(
	built: BuiltEnvelope | undefined,
	peaks: WaveformPeaks,
	request: EnvelopeRequest,
): built is BuiltEnvelope {
	return built !== undefined && isSameShape(built, peaks, request) && isCovered(built, request);
}

function placed(built: BuiltEnvelope, request: EnvelopeRequest): PlacedEnvelope | undefined {
	const { body, wave } = built;
	if (!wave) return undefined;

	return {
		body,
		shiftPx: (built.anchorSeconds - request.startSeconds) * request.pixelsPerSecond,
		wave,
	};
}

// Buckets are keyed to absolute pairs, so between rebuilds the outline only moves along x
export function createEnvelopeCache(): EnvelopeCache {
	let built: BuiltEnvelope | undefined;

	return {
		clear: () => {
			built = undefined;
		},
		place: (peaks, request) => {
			if (!peaks) return;
			if (!isKept(built, peaks, request)) built = build(peaks, request);

			return placed(built, request);
		},
	};
}
