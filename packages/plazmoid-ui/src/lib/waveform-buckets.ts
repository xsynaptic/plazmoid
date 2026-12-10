import type { Milliseconds } from '#lib/units.ts';

/** Interleaved min, max per channel per pair; `fullScale` unset follows the array: 128, 32768 or 1 */
export interface WaveformPeaks {
	channels?: number;
	fullScale?: number;
	pairsPerSecond: number;
	/** One linear RMS value per pair, mono, on the same scale as `samples` */
	rms?: Float32Array | Int8Array | Int16Array;
	/** The track's quiet and loud RMS in the units of `rms`: the 10th and 95th percentiles of its pairs above -60 dBFS; without it an energy tint draws untinted, and without `rms` one with a hue draws the hue alone */
	rmsRange?: readonly [quiet: number, loud: number];
	samples: Float32Array | Int8Array | Int16Array;
}

interface WaveformBody {
	high: number;
	low: number;
}

interface WaveformBucket {
	body: undefined | WaveformBody;
	fromPair: number;
	high: number;
	low: number;
	toPair: number;
	x: number;
}

interface BucketView {
	anchorSeconds?: number;
	pixelsPerSecond: number;
	startSeconds: number;
	width: number;
}

export function peaksFullScale({ fullScale, samples }: WaveformPeaks): number {
	if (fullScale !== undefined) return fullScale;
	if (samples instanceof Int8Array) return 128;

	return samples instanceof Int16Array ? 32_768 : 1;
}

export function pairsIn(peaks: WaveformPeaks): number {
	return Math.floor(peaks.samples.length / (Math.max(1, peaks.channels ?? 1) * 2));
}

function foldPairs(peaks: WaveformPeaks, fromPair: number, toPair: number): [number, number] {
	const { samples } = peaks;
	const channels = Math.max(1, peaks.channels ?? 1);
	const stride = channels * 2;
	const fullScale = peaksFullScale(peaks);
	let low = 0;
	let high = 0;

	for (let pair = Math.max(0, fromPair); pair < Math.min(pairsIn(peaks), toPair); pair += 1) {
		for (let channel = 0; channel < channels; channel += 1) {
			const at = pair * stride + channel * 2;

			low = Math.min(low, samples[at] ?? 0);
			high = Math.max(high, samples[at + 1] ?? 0);
		}
	}

	return [low / fullScale, high / fullScale];
}

export function foldRms(
	peaks: WaveformPeaks,
	fromPair: number,
	toPair: number,
): number | undefined {
	const { rms } = peaks;
	const from = Math.max(0, fromPair);
	const to = Math.min(pairsIn(peaks), toPair);
	if (!rms || to <= from || to > rms.length) return undefined;

	let power = 0;

	for (let pair = from; pair < to; pair += 1) power += (rms[pair] ?? 0) ** 2;

	return Math.sqrt(power / (to - from)) / peaksFullScale(peaks);
}

// Keyed to absolute pairs; keyed to the window, the same samples re-bucket every frame and judder
export function waveformBuckets(
	peaks: WaveformPeaks,
	view: BucketView,
	spreadMs: Milliseconds = 0,
): Array<WaveformBucket> {
	const { pairsPerSecond } = peaks;
	if (pairsPerSecond <= 0 || view.pixelsPerSecond <= 0) return [];

	const pxPerPair = view.pixelsPerSecond / pairsPerSecond;
	const pairs = Math.max(1, Math.round(1 / pxPerPair));
	const openingPair = view.startSeconds * pairsPerSecond;
	const anchorPair = (view.anchorSeconds ?? view.startSeconds) * pairsPerSecond;
	const first = Math.floor(openingPair / pairs) - 1;
	const count = Math.ceil(view.width / (pairs * pxPerPair)) + 3;
	// Whole buckets, so a spread peak stays keyed to absolute pairs
	const spreadPairs = Math.floor(Math.max(0, (spreadMs / 1000) * pairsPerSecond) / pairs) * pairs;
	const buckets: Array<WaveformBucket> = [];

	for (let index = 0; index < count; index += 1) {
		const fromPair = (first + index) * pairs;
		const toPair = fromPair + pairs;
		const [low, high] = foldPairs(peaks, fromPair - spreadPairs, toPair + spreadPairs);
		const rms = foldRms(peaks, fromPair, toPair);
		// RMS and peaks are rounded separately, so RMS can land a step past a peak
		const body =
			rms === undefined ? undefined : { high: Math.min(high, rms), low: Math.max(low, -rms) };

		buckets.push({ body, fromPair, high, low, toPair, x: (fromPair - anchorPair) * pxPerPair });
	}

	return buckets;
}
