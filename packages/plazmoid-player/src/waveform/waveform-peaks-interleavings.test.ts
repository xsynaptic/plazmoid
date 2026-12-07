import { fc } from '@fast-check/vitest';
import { pairsPerRecord, recordsByteRange, recordsPerChunk } from '@xsynaptic/plazmoid-wavedata';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { PeaksReader } from '#waveform/waveform-peaks.ts';

import { sampleWaveform } from '#test/wavedata.ts';
import { retryDelayMs } from '#waveform/retry-delay.ts';
import { openPeaks } from '#waveform/waveform-peaks.ts';

type Answer = (typeof answerKinds)[number];

interface Asked {
	firstChunk: number;
	hasGapBefore: boolean;
	isAwaitable: boolean;
	span: number;
	window: Array<number>;
}

interface Caller {
	chunks: Array<number>;
	isWoken: boolean;
}

type ChunkModel =
	| { dueAtMs: number; failures: number; kind: 'backing-off' }
	| { failures: number; kind: 'due' }
	| { failures: number; kind: 'fetching' }
	| { kind: 'landed' };

interface Session {
	answered: Array<{ answer: Answer; chunk: number }>;
	callers: Array<Caller>;
	chunks: Map<number, ChunkModel>;
	clockMs: number;
	inFlight: Array<number>;
	reader: PeaksReader;
	scheduler: fc.Scheduler;
}

type Step =
	| { firstChunk: number; kind: 'request'; span: number }
	| { kind: 'answer' }
	| { kind: 'wait'; ms: number };

type Tally = Record<(typeof tallyNames)[number], number>;

const answerKinds = ['lands', 'ignored', 'short', 'offline'] as const;
const tallyNames = [
	'askedWhileBackingOff',
	'askedWhileFetching',
	'askedWhenDue',
	'landedAfterFailure',
	'wokenByTimer',
] as const;

const chunkCount = 3;
const chunkPairs = recordsPerChunk * pairsPerRecord;
const pairCount = 20_000;
const pairsPerSecond = 100;
const chunkSeconds = chunkPairs / pairsPerSecond;
const durationSeconds = pairCount / pairsPerSecond;
const source = sampleWaveform('interleavings');
const chunkRanges = Array.from({ length: chunkCount }, (_, chunk) => {
	const range = recordsByteRange(source, chunk * recordsPerChunk, (chunk + 1) * recordsPerChunk);

	if (!range) throw new Error(`Chunk ${String(chunk)} has no byte range`);

	return range;
});

const steps = fc.array(
	fc.oneof(
		fc.record({
			firstChunk: fc.integer({ max: chunkCount - 1, min: 0 }),
			kind: fc.constant('request' as const),
			span: fc.integer({ max: chunkCount - 1, min: 0 }),
		}),
		fc.constant({ kind: 'answer' } as const),
		fc.record({ kind: fc.constant('wait' as const), ms: fc.constantFrom(1000, 2000, 4000) }),
	),
	{ maxLength: 40, size: 'max' },
) satisfies fc.Arbitrary<Array<Step>>;

const answerCycles = fc.array(fc.constantFrom(...answerKinds), { maxLength: 6, minLength: 1 });

let runs = 0;

function byNumber(first: number, second: number): number {
	return first - second;
}

function chunkOfRange(rangeHeader: null | string): number {
	const chunk = chunkRanges.findIndex(
		([start, end]) => rangeHeader === `bytes=${String(start)}-${String(end - 1)}`,
	);

	if (chunk === -1) throw new Error(`No chunk asks for ${String(rangeHeader)}`);

	return chunk;
}

function respond(answer: Answer, chunk: number): Promise<Response> {
	const [start, end] = chunkRanges[chunk] ?? [0, 0];
	const length = end - start;

	switch (answer) {
		case 'ignored': {
			return Promise.resolve(new Response(new Uint8Array(length), { status: 200 }));
		}
		case 'lands': {
			return Promise.resolve(new Response(new Uint8Array(length).fill(chunk + 1), { status: 206 }));
		}
		case 'offline': {
			return Promise.reject(new TypeError('Failed to fetch'));
		}
		case 'short': {
			return Promise.resolve(new Response(new Uint8Array(length - 12), { status: 206 }));
		}
	}
}

function openSession(scheduler: fc.Scheduler, answerCycle: Array<Answer>): Session {
	runs += 1;

	const session: Omit<Session, 'reader'> = {
		answered: [],
		callers: [],
		chunks: new Map(),
		clockMs: 0,
		inFlight: [],
		scheduler,
	};
	let calls = 0;

	vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
		const chunk = chunkOfRange(new Headers(init?.headers).get('Range'));
		const answer = answerCycle[calls % answerCycle.length] ?? 'lands';

		calls += 1;
		session.inFlight.push(chunk);
		await scheduler.schedule(Promise.resolve(), `chunk ${String(chunk)}`);
		session.inFlight.splice(session.inFlight.indexOf(chunk), 1);
		session.answered.push({ answer, chunk });

		return respond(answer, chunk);
	});

	const url = `https://files.test/waveform/interleavings-${String(runs)}.wavedata`;

	return { ...session, reader: openPeaks(url, { ...source, url }) };
}

// Fake timers stand in for `setTimeout` alone, so a real turn drains every microtask an answer starts
function drain(): Promise<void> {
	return new Promise((resolve) => {
		globalThis.setImmediate(resolve);
	});
}

function windowOf(firstChunk: number, span: number): [number, number] {
	const lastChunk = Math.min(chunkCount - 1, firstChunk + span);

	return [firstChunk * chunkSeconds + 1, Math.min(durationSeconds, lastChunk * chunkSeconds + 1)];
}

function chunksBetween(firstChunk: number, span: number): Array<number> {
	const chunks: Array<number> = [];

	for (let chunk = firstChunk; chunk <= Math.min(chunkCount - 1, firstChunk + span); chunk += 1) {
		chunks.push(chunk);
	}

	return chunks;
}

function hasGap({ chunks }: Session, window: Array<number>): boolean {
	return window.some((chunk) => chunks.get(chunk)?.kind !== 'landed');
}

function expectedPending({ chunks }: Session, window: Array<number>): Array<[number, number]> {
	return window
		.filter((chunk) => chunks.get(chunk)?.kind !== 'landed')
		.map((chunk) => [
			(chunk * chunkPairs) / pairsPerSecond,
			Math.min(pairCount, (chunk + 1) * chunkPairs) / pairsPerSecond,
		]);
}

function askModel({ chunks }: Session, chunk: number, tally: Tally): void {
	const state = chunks.get(chunk);

	switch (state?.kind) {
		case 'backing-off': {
			tally.askedWhileBackingOff += 1;
			return;
		}
		case 'due': {
			tally.askedWhenDue += 1;
			chunks.set(chunk, { failures: state.failures, kind: 'fetching' });
			return;
		}
		case 'fetching': {
			tally.askedWhileFetching += 1;
			return;
		}
		case 'landed': {
			return;
		}
		case undefined: {
			chunks.set(chunk, { failures: 0, kind: 'fetching' });
		}
	}
}

function request(
	session: Session,
	{ firstChunk, span }: Extract<Step, { kind: 'request' }>,
	tally: Tally,
): Asked {
	const window = chunksBetween(firstChunk, span);
	const hasGapBefore = hasGap(session, window);

	for (const chunk of window) askModel(session, chunk, tally);

	const changed = session.reader.request(...windowOf(firstChunk, span));

	if (changed) {
		const caller: Caller = { chunks: window, isWoken: false };

		session.callers.push(caller);
		void changed.then(() => {
			caller.isWoken = true;
		});
	}

	return { firstChunk, hasGapBefore, isAwaitable: changed !== undefined, span, window };
}

function expectRequestAnswered(
	session: Session,
	{ firstChunk, hasGapBefore, isAwaitable, span, window }: Asked,
): void {
	expect(isAwaitable, 'request() answers undefined exactly when its window has no gap').toBe(
		hasGapBefore,
	);
	expect(
		session.reader.pending(...windowOf(firstChunk, span)),
		'pending() is the window minus what has landed',
	).toStrictEqual(expectedPending(session, window));
}

async function answer(session: Session, tally: Tally): Promise<void> {
	if (session.scheduler.count() === 0) return;

	await session.scheduler.waitNext(1);
	await drain();

	const landed = session.answered.at(-1);

	if (!landed) throw new Error('The scheduler released no fetch');

	const state = session.chunks.get(landed.chunk);

	if (state?.kind !== 'fetching') throw new Error(`Chunk ${String(landed.chunk)} answered unasked`);

	if (landed.answer === 'lands') {
		if (state.failures > 0) tally.landedAfterFailure += 1;

		session.chunks.set(landed.chunk, { kind: 'landed' });
		return;
	}

	const failures = state.failures + 1;

	session.chunks.set(landed.chunk, {
		dueAtMs: session.clockMs + retryDelayMs(failures),
		failures,
		kind: 'backing-off',
	});
}

async function wait(session: Session, ms: number, tally: Tally): Promise<void> {
	const unwoken = session.callers.filter((caller) => !caller.isWoken);

	session.clockMs += ms;
	await vi.advanceTimersByTimeAsync(ms);
	await drain();

	for (const [chunk, state] of session.chunks) {
		if (state.kind !== 'backing-off' || state.dueAtMs > session.clockMs) continue;

		session.chunks.set(chunk, { failures: state.failures, kind: 'due' });
	}

	if (unwoken.some((caller) => caller.isWoken)) tally.wokenByTimer += 1;
}

function expectReaderMatches(session: Session): void {
	const fetching = [...session.chunks]
		.filter(([, state]) => state.kind === 'fetching')
		.map(([chunk]) => chunk);
	const backingOff = [...session.chunks].filter(([, state]) => state.kind === 'backing-off');

	expect(
		session.inFlight.toSorted(byNumber),
		'a chunk is fetched twice at once, or a landed or held one is fetched again',
	).toStrictEqual(fetching.toSorted(byNumber));
	expect(vi.getTimerCount(), 'one back-off timer runs per chunk backing off').toBe(
		backingOff.length,
	);
	expect(
		session.reader.pending(0, durationSeconds),
		'pending() is the window minus what has landed',
	).toStrictEqual(expectedPending(session, chunksBetween(0, chunkCount - 1)));

	for (const caller of session.callers) {
		if (caller.isWoken || !hasGap(session, caller.chunks)) continue;

		const isAwaited = caller.chunks.some((chunk) => {
			const kind = session.chunks.get(chunk)?.kind;

			return kind === 'fetching' || kind === 'backing-off';
		});

		expect(isAwaited, `a caller awaiting chunks ${caller.chunks.join(', ')} is stranded`).toBe(
			true,
		);
	}
}

async function runStep(session: Session, step: Step, tally: Tally): Promise<void> {
	switch (step.kind) {
		case 'answer': {
			await answer(session, tally);
			expectReaderMatches(session);
			return;
		}
		case 'request': {
			const asked = request(session, step, tally);

			expectReaderMatches(session);
			expectRequestAnswered(session, asked);
			return;
		}
		case 'wait': {
			await wait(session, step.ms, tally);
			expectReaderMatches(session);
		}
	}
}

function keepsEveryCallerServed(tally: Tally) {
	return fc.asyncProperty(fc.scheduler(), steps, answerCycles, async (scheduler, run, cycle) => {
		const session = openSession(scheduler, cycle);

		// A failed run's timers would otherwise count against the shrink runs after it
		try {
			for (const step of run) await runStep(session, step, tally);
		} finally {
			vi.clearAllTimers();
		}
	});
}

function isEveryPathReached(tally: Tally): boolean {
	return Object.values(tally).every((count) => count > 0);
}

// A miss on a rarely reached path gets fresh seeds before it fails
const coverageRounds = 5;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test(
	'requests, answers and back-offs in any order never fetch a chunk twice and never strand a caller',
	{ timeout: 30_000 },
	async () => {
		const tally: Tally = {
			askedWhenDue: 0,
			askedWhileBackingOff: 0,
			askedWhileFetching: 0,
			landedAfterFailure: 0,
			wokenByTimer: 0,
		};

		for (let round = 0; round < coverageRounds && !isEveryPathReached(tally); round += 1) {
			await fc.assert(keepsEveryCallerServed(tally), { numRuns: 1000 });
		}

		for (const name of tallyNames) {
			expect(tally[name], `no run reached ${name}`).toBeGreaterThan(0);
		}
	},
);
