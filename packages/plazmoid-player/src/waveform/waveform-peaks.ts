import type { WaveformBands, WaveformPeaks } from '@xsynaptic/plazmoid-ui';
import type { RecordTargets, WavedataDescriptor } from '@xsynaptic/plazmoid-wavedata';

import {
	bandCount,
	decibelRange,
	pairsPerRecord,
	recordsByteRange,
	recordsPerChunk,
	rmsRangeInSampleUnits,
	samplesPerPair,
	samplesPerRecord,
	splitRecords,
} from '@xsynaptic/plazmoid-wavedata';

import { retryDelayMs } from '#waveform/retry-delay.ts';

// One reader per address, so a chunk that landed is never asked for twice

const chunkPairs = recordsPerChunk * pairsPerRecord;

const cache = new Map<string, PeaksReader>();

export interface PeaksReader {
	bands: undefined | WaveformBands;
	durationSeconds: number;
	nextChange: () => Promise<void>;
	// Silent where a chunk has not landed
	peaks: WaveformPeaks;
	pending: (fromSeconds: number, toSeconds: number) => Array<[number, number]>;
	// `undefined` once the window has landed; otherwise settles on the next change, for the caller to ask again
	request: (fromSeconds: number, toSeconds: number) => Promise<void> | undefined;
}

export function openPeaks(url: string, source: WavedataDescriptor): PeaksReader {
	const cached = cache.get(url);
	if (cached) return cached;

	const reader = createReader(url, source);

	cache.set(url, reader);

	return reader;
}

export function peekPeaks(url: string): PeaksReader | undefined {
	return cache.get(url);
}

// Dropped by role, not age, so a run of preloads never evicts a reader in view
export function keepPeaks(urls: ReadonlyArray<string | undefined>): void {
	for (const url of cache.keys()) if (!urls.includes(url)) cache.delete(url);
}

// A 200 ignored the range; a 206 of any other length can't be placed, since CORS hides `Content-Range`
async function fetchRange(
	url: string,
	[start, end]: [start: number, end: number],
): Promise<Uint8Array | undefined> {
	try {
		const response = await fetch(url, {
			headers: { Range: `bytes=${String(start)}-${String(end - 1)}` },
		});

		if (response.status !== 206) {
			await response.body?.cancel();
			return undefined;
		}

		const bytes = new Uint8Array(await response.arrayBuffer());

		return bytes.length === end - start ? bytes : undefined;
	} catch {
		return undefined;
	}
}

function toWaveformBands(
	{ medians }: NonNullable<WavedataDescriptor['bands']>,
	{ pairCount, sampleRate }: WavedataDescriptor,
): WaveformBands & { levels: Uint8Array } {
	return {
		bandCount,
		framesPerSecond: sampleRate / samplesPerRecord,
		levels: new Uint8Array(Math.ceil(pairCount / pairsPerRecord) * bandCount),
		medians,
		minDecibels: -decibelRange,
	};
}

function createReader(url: string, source: WavedataDescriptor): PeaksReader {
	type ChunkState =
		| { failures: number; kind: 'backing-off' }
		| { failures: number; kind: 'due' }
		| { failures: number; kind: 'fetching' }
		| { kind: 'landed' };

	const { bands, pairCount, sampleRate } = source;
	const pairsPerSecond = sampleRate / samplesPerPair;
	const samples = new Int8Array(pairCount * 2);
	const rms = new Float32Array(pairCount);
	const waveformBands = bands && toWaveformBands(bands, source);
	const targets: RecordTargets = waveformBands
		? { levels: waveformBands.levels, rms, samples }
		: { rms, samples };
	const chunkCount = Math.ceil(pairCount / chunkPairs);
	const chunkStates = new Map<number, ChunkState>();
	let announce: () => void;
	let changed: Promise<void>;

	function awaitChange(): void {
		changed = new Promise((resolve) => {
			announce = () => {
				awaitChange();
				resolve();
			};
		});
	}

	awaitChange();

	function chunksIn(fromSeconds: number, toSeconds: number): Array<number> {
		const first = Math.floor(Math.max(0, fromSeconds * pairsPerSecond) / chunkPairs);
		const last = Math.min(
			chunkCount - 1,
			Math.floor(Math.max(0, toSeconds * pairsPerSecond) / chunkPairs),
		);

		const chunks: Array<number> = [];

		for (let chunk = first; chunk <= last; chunk += 1) chunks.push(chunk);

		return chunks;
	}

	function gapsIn(fromSeconds: number, toSeconds: number): Array<number> {
		return chunksIn(fromSeconds, toSeconds).filter(
			(chunk) => chunkStates.get(chunk)?.kind !== 'landed',
		);
	}

	async function load(chunk: number, failuresBefore: number): Promise<void> {
		const fromRecord = chunk * recordsPerChunk;
		const range = recordsByteRange(source, fromRecord, fromRecord + recordsPerChunk);
		const bytes = range && (await fetchRange(url, range));

		if (bytes) {
			splitRecords(bytes, targets, { ...source, fromRecord });
			chunkStates.set(chunk, { kind: 'landed' });
			announce();
			return;
		}

		const failures = failuresBefore + 1;

		chunkStates.set(chunk, { failures, kind: 'backing-off' });
		setTimeout(() => {
			chunkStates.set(chunk, { failures, kind: 'due' });
			announce();
		}, retryDelayMs(failures));
	}

	function askFor(chunk: number): void {
		const state = chunkStates.get(chunk);

		if (state?.kind === 'fetching' || state?.kind === 'backing-off') return;

		const failures = state?.kind === 'due' ? state.failures : 0;

		chunkStates.set(chunk, { failures, kind: 'fetching' });
		void load(chunk, failures);
	}

	return {
		bands: waveformBands,
		durationSeconds: pairCount / pairsPerSecond,
		nextChange: () => changed,
		peaks: { pairsPerSecond, rms, rmsRange: rmsRangeInSampleUnits(source), samples },
		pending: (fromSeconds, toSeconds) =>
			gapsIn(fromSeconds, toSeconds).map((chunk) => [
				(chunk * chunkPairs) / pairsPerSecond,
				Math.min(pairCount, (chunk + 1) * chunkPairs) / pairsPerSecond,
			]),
		request: (fromSeconds, toSeconds) => {
			const gaps = gapsIn(fromSeconds, toSeconds);

			for (const chunk of gaps) askFor(chunk);

			return gaps.length > 0 ? changed : undefined;
		},
	};
}
