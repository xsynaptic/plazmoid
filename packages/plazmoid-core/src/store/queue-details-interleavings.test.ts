import type { StoreApi } from 'zustand/vanilla';

import { fc } from '@fast-check/vitest';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { PlayerStore } from '#store/player-types.ts';
import type { PlayerUrls, Track, TrackDetail } from '#types.ts';

import { createMockEngine } from '#engine/audio-engine-mock.ts';
import { createMemoryStorage } from '#lib/storage.ts';
import { createWritablePlayerStore } from '#store/player-store.ts';
import { windowTracks } from '#store/queue-window.ts';

type Outcome = 'nothing' | 'ok' | 'reject';

interface DetailCall {
	generation: number;
	isSettled: boolean;
	settle: (outcome: Outcome) => void;
	trackId: string;
}

interface Session {
	// Keyed `generation:trackId`; once a host says it has nothing, the player doesn't ask again
	answeredNothing: Set<string>;
	calls: Array<DetailCall>;
	// The resolver installed last, or `undefined` when there's none
	generation: number | undefined;
	generations: number;
	store: StoreApi<PlayerStore>;
}

interface Step {
	at: number;
	kind: StepKind;
	outcome: Outcome;
	to: number;
}

type StepKind = keyof typeof stepActions;

interface Tally {
	duplicateChecks: number;
	retries: number;
	staleAnswers: number;
	strandChecks: number;
}

const catalog = ['a', 'b', 'c', 'd'].map((trackId): Track => ({
	artistLine: 'Nebula Drift',
	releaseTitle: 'Cosmic Drift',
	title: trackId,
	trackId,
}));

function detailOf(generation: number): TrackDetail {
	return { trackCount: generation };
}

function pendingCalls({ calls }: Session): Array<DetailCall> {
	return calls.filter((call) => !call.isSettled);
}

function install(session: Session): void {
	session.generations += 1;

	const generation = session.generations;

	session.generation = generation;
	configureDetail(session, (track) => {
		const { promise, reject, resolve } = Promise.withResolvers<TrackDetail | undefined>();
		const call: DetailCall = {
			generation,
			isSettled: false,
			settle: (outcome) => {
				call.isSettled = true;
				if (outcome === 'nothing')
					session.answeredNothing.add(`${String(generation)}:${track.trackId}`);
				if (outcome === 'reject') reject(new Error('The detail host is down'));
				else resolve(outcome === 'ok' ? detailOf(generation) : undefined);
			},
			trackId: track.trackId,
		};

		session.calls.push(call);

		return promise;
	});
}

function configureDetail(session: Session, detail: PlayerUrls['detail']): void {
	session.store.getState().configure({
		urls: {
			detail,
			stream: () => Promise.resolve({ sources: [], status: 'ok' }),
		},
	});
}

const stepActions = {
	answer: (session, { at, outcome }) => {
		const pending = pendingCalls(session);

		pending[at % Math.max(1, pending.length)]?.settle(outcome);
	},
	clear: ({ store }) => {
		store.getState().clearQueue();
	},
	'drop-resolver': (session) => {
		session.generation = undefined;
		configureDetail(session, undefined);
	},
	'load-queue': ({ store }, { at, to }) => {
		store.getState().loadQueue(catalog.slice(Math.min(at, to), Math.max(at, to) + 1));
	},
	move: ({ store }, { at, to }) => {
		store.getState().moveTrack(at, to);
	},
	next: ({ store }) => {
		store.getState().next();
	},
	'play-at': ({ store }, { at }) => {
		store.getState().playAt(at);
	},
	'queue-track': ({ store }, { at }) => {
		const track = catalog[at];

		if (track) store.getState().queueTracks([track]);
	},
	remove: ({ store }, { at }) => {
		store.getState().removeAt(at);
	},
	'swap-resolver': (session) => {
		install(session);
	},
	tick: async () => {
		await vi.advanceTimersByTimeAsync(30_000);
	},
} satisfies Record<string, (session: Session, step: Step) => Promise<void> | void>;

function kinds(weight: number, ...stepKinds: Array<StepKind>) {
	return { arbitrary: fc.constantFrom(...stepKinds), weight };
}

const steps = fc.array(
	fc.record({
		at: fc.nat({ max: 3 }),
		kind: fc.oneof(
			kinds(2, 'clear', 'load-queue', 'move', 'next', 'play-at', 'queue-track', 'remove'),
			kinds(1, 'drop-resolver', 'swap-resolver'),
			kinds(4, 'answer'),
			kinds(1, 'tick'),
		),
		outcome: fc.constantFrom<Outcome>('ok', 'ok', 'nothing', 'reject'),
		to: fc.nat({ max: 3 }),
	}),
	{ maxLength: 30, minLength: 1, size: 'max' },
);

async function settle(): Promise<void> {
	await vi.advanceTimersByTimeAsync(0);
}

function expectOneRequestPerTrack(session: Session, tally: Tally): void {
	const inFlight = pendingCalls(session)
		.filter((call) => call.generation === session.generation)
		.map((call) => call.trackId);

	if (inFlight.length > 0) tally.duplicateChecks += 1;

	expect(inFlight, 'a track was asked for twice under one resolver').toStrictEqual([
		...new Set(inFlight),
	]);
}

function expectOnlyQueuedDetails({ store }: Session): void {
	const { details, queue } = store.getState();
	const queuedIds = new Set(queue.map((track) => track.trackId));

	expect(
		[...details.keys()].filter((trackId) => !queuedIds.has(trackId)),
		'a detail is held for a track that is not queued',
	).toStrictEqual([]);
}

async function runStep(session: Session, step: Step, tally: Tally): Promise<void> {
	const pending = pendingCalls(session);
	const answered =
		step.kind === 'answer' ? pending[step.at % Math.max(1, pending.length)] : undefined;
	const callsBefore = session.calls.length;
	const detailsBefore = session.store.getState().details;
	const isStale =
		answered !== undefined &&
		answered.generation !== session.generation &&
		session.store.getState().queue.some((track) => track.trackId === answered.trackId);

	await stepActions[step.kind](session, step);
	await settle();

	if (step.kind === 'tick' && session.calls.length > callsBefore) tally.retries += 1;

	if (isStale) {
		tally.staleAnswers += 1;
		expect(
			session.store.getState().details,
			'an answer from a replaced resolver changed the details',
		).toBe(detailsBefore);
	}

	expectOneRequestPerTrack(session, tally);
	expectOnlyQueuedDetails(session);
}

// Answer everything successfully; whatever the window still lacks after that is stuck
async function drain(session: Session): Promise<void> {
	for (let round = 0; round < 20; round += 1) {
		const pending = pendingCalls(session);

		if (pending.length === 0 && vi.getTimerCount() === 0) return;

		for (const call of pending) call.settle('ok');

		await settle();
		await vi.advanceTimersByTimeAsync(30_000);
	}

	throw new Error('The detail requests never went quiet');
}

function expectWindowAnswered(session: Session, tally: Tally): void {
	const { generation, store } = session;
	if (generation === undefined) return;

	const state = store.getState();

	for (const track of windowTracks(state)) {
		const detail = state.details.get(track.trackId);

		expect(detail, `${track.trackId} was left waiting`).toBeDefined();

		if (session.answeredNothing.has(`${String(generation)}:${track.trackId}`)) continue;

		tally.strandChecks += 1;
		expect(detail, `${track.trackId} was left without the current resolver's detail`).toStrictEqual(
			detailOf(generation),
		);
	}
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });
});

afterEach(() => {
	vi.useRealTimers();
});

test('queue changes, resolver swaps, answers and retries in any order land only the current resolver’s detail, once per track', async () => {
	const tally: Tally = { duplicateChecks: 0, retries: 0, staleAnswers: 0, strandChecks: 0 };

	await fc.assert(
		fc.asyncProperty(steps, async (sessionSteps) => {
			vi.clearAllTimers();

			const session: Session = {
				answeredNothing: new Set(),
				calls: [],
				generation: undefined,
				generations: 0,
				store: createWritablePlayerStore({
					createEngine: createMockEngine().createEngine,
					storage: createMemoryStorage(),
				}),
			};

			install(session);

			for (const step of sessionSteps) await runStep(session, step, tally);

			await drain(session);
			expectWindowAnswered(session, tally);
		}),
		{ numRuns: 1000 },
	);

	for (const [name, count] of Object.entries(tally)) {
		expect(count, `no run reached ${name}`).toBeGreaterThan(0);
	}
	// 1,000 runs take about a second alone, but several while the whole suite runs
}, 30_000);
