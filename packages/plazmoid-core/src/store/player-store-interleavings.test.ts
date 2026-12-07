import type { StoreApi } from 'zustand/vanilla';

import { fc } from '@fast-check/vitest';
import { expect, test, vi } from 'vitest';

import type { AudioEngine, AudioEngineCallbacks } from '#engine/audio-engine.ts';
import type { PlayerStore } from '#store/player-types.ts';
import type { PlaybackErrorStage, StreamResolution, Track } from '#types.ts';

import { createMemoryStorage } from '#lib/storage.ts';
import { isTerminalStatus } from '#store/playback-controller.ts';
import { createWritablePlayerStore } from '#store/player-store.ts';
import { loadedTrack } from '#store/selectors.ts';
import { makeTrack } from '#test/player-store.ts';

type Answer = keyof typeof resolutions;

type ElementEvent =
	{ kind: 'ended' | 'pause' | 'playing' | 'waiting' } | { kind: 'error'; stage: FailureStage };

// As in a browser, events wait in a queue, and `load()` throws away whatever is still waiting
interface ElementDouble {
	callbacks?: AudioEngineCallbacks;
	events: Array<ElementEvent>;
	// A media error aborts the fetch, so a source fails at most once until the next `load()`
	failure: FailureStage | undefined;
	isPaused: boolean;
	isReady: boolean;
	// Makes the next `play()` fail the way autoplay rules refuse one
	isRefusing: boolean;
	src: string | undefined;
}

type FailureStage = Exclude<PlaybackErrorStage, 'resolve'>;

interface Session {
	answerOf: (call: number) => Answer;
	calls: number;
	element: ElementDouble;
	emit: () => AudioEngineCallbacks;
	// Lets the stream resolver tell a retry after an error from any other load
	isDeliveringError: boolean;
	mostRetriesInChain: number;
	retriesInChain: number;
	scheduler: fc.Scheduler;
	store: StoreApi<PlayerStore>;
	tally: Tally;
}

interface Step {
	at: number;
	kind: StepKind;
	stage: FailureStage;
	to: number;
}

type StepKind = keyof typeof stepActions;

interface Tally {
	errorsShown: number;
	eventsDropped: number;
	refusals: number;
	retries: number;
	settledPaused: number;
	settledPlaying: number;
	staleAnswers: number;
	terminalHeld: number;
	unplayable: number;
}

const catalog = ['a', 'b', 'c', 'd'].map(makeTrack);
const release = catalog.slice(0, 3);
const declinedType = 'audio/x-declined';

const resolutions = {
	capped: () => Promise.resolve({ status: 'capped' }),
	declined: (url) => Promise.resolve({ sources: [{ type: declinedType, url }], status: 'ok' }),
	empty: () => Promise.resolve({ sources: [], status: 'ok' }),
	ok: (url) => Promise.resolve({ sources: [{ url }], status: 'ok' }),
	reject: () => Promise.reject(new Error('The resolver is down')),
} satisfies Record<string, (url: string) => Promise<StreamResolution>>;

function queue(element: ElementDouble, event: ElementEvent): void {
	element.events.push(event);
}

function deliver(session: Session): void {
	const event = session.element.events.shift();
	if (!event) return;

	const callbacks = session.emit();

	switch (event.kind) {
		// The browser fires `pause` and `ended` back to back
		case 'ended': {
			callbacks.onStatus('paused');
			callbacks.onEnded();
			return;
		}
		case 'error': {
			session.isDeliveringError = true;
			callbacks.onError(event.stage);
			session.isDeliveringError = false;
			return;
		}
		case 'pause': {
			callbacks.onStatus('paused');
			return;
		}
		case 'playing': {
			session.retriesInChain = 0;
			callbacks.onStatus('playing');
			return;
		}
		case 'waiting': {
			callbacks.onStatus('loading');
			return;
		}
	}
}

function pauseElement(element: ElementDouble): void {
	if (element.isPaused) return;

	element.isPaused = true;
	queue(element, { kind: 'pause' });
}

const stepActions = {
	clear: ({ store }) => {
		store.getState().clearQueue();
	},
	'element-buffers': ({ element }) => {
		if (element.src === undefined || element.isReady || element.failure !== undefined) return;

		element.isReady = true;
		if (!element.isPaused) queue(element, { kind: 'playing' });
	},
	'element-ends': ({ element }) => {
		if (!element.isReady || element.isPaused) return;

		element.isPaused = true;
		queue(element, { kind: 'ended' });
	},
	// A failed element doesn't pause itself
	'element-fails': ({ element }, { stage }) => {
		if (element.src === undefined || element.failure !== undefined) return;

		element.failure = stage;
		element.isReady = false;
		queue(element, { kind: 'error', stage });
	},
	'element-refuses-play': ({ element }) => {
		element.isRefusing = true;
	},
	'element-reports': (session) => {
		deliver(session);
	},
	'element-stalls': ({ element }) => {
		if (!element.isReady || element.isPaused) return;

		element.isReady = false;
		queue(element, { kind: 'waiting' });
	},
	'element-system-pause': ({ element }) => {
		pauseElement(element);
	},
	move: ({ store }, { at, to }) => {
		store.getState().moveTrack(at, to);
	},
	next: ({ store }) => {
		store.getState().next();
	},
	pause: ({ store }) => {
		store.getState().pause();
	},
	play: ({ store }) => {
		store.getState().play();
	},
	'play-at': ({ store }, { at }) => {
		store.getState().playAt(at);
	},
	'play-queue': ({ store }, { at }) => {
		store.getState().playQueue(release, release[at % release.length]?.trackId);
	},
	'play-track': ({ store }, { at }) => {
		const track = catalog[at];

		if (track) store.getState().playTrack(track);
	},
	previous: ({ store }) => {
		store.getState().previous();
	},
	remove: ({ store }, { at }) => {
		store.getState().removeAt(at);
	},
	resolve: async ({ scheduler }) => {
		if (scheduler.count() > 0) await scheduler.waitNext(1);
	},
	// Rotated by `at`, so the loaded entry lands somewhere new while a load or a retry is out
	sort: ({ store }, { at }) => {
		const queueIds = store.getState().queue.map((track) => track.queueId);
		const pivot = queueIds.length === 0 ? 0 : (at + 1) % queueIds.length;

		store.getState().setQueueOrder([...queueIds.slice(pivot), ...queueIds.slice(0, pivot)]);
	},
	toggle: ({ store }) => {
		store.getState().togglePaused();
	},
} satisfies Record<string, (session: Session, step: Step) => Promise<void> | void>;

function kinds(weight: number, ...stepKinds: Array<StepKind>) {
	return { arbitrary: fc.constantFrom(...stepKinds), weight };
}

// Weighted so answers and element events land between presses as often as presses land between them
const steps = fc.array(
	fc.record({
		at: fc.nat({ max: 3 }),
		kind: fc.oneof(
			kinds(
				1,
				'clear',
				'move',
				'next',
				'play-at',
				'play-queue',
				'play-track',
				'previous',
				'remove',
				'sort',
			),
			kinds(3, 'pause', 'play', 'toggle'),
			kinds(1, 'element-ends', 'element-refuses-play', 'element-stalls', 'element-system-pause'),
			kinds(2, 'element-buffers', 'element-fails'),
			kinds(5, 'element-reports'),
			kinds(3, 'resolve'),
		),
		stage: fc.constantFrom('decode' as const, 'network' as const, 'unsupported' as const),
		to: fc.nat({ max: 3 }),
	}),
	{ maxLength: 40, minLength: 1, size: 'max' },
);

const answers = fc.array(
	fc.constantFrom<Answer>('ok', 'ok', 'ok', 'ok', 'ok', 'capped', 'declined', 'empty', 'reject'),
	{ minLength: 1 },
);

function sourceUrl(track: Track, call: number): string {
	const queueId =
		'queueId' in track && typeof track.queueId === 'string' ? track.queueId : 'unqueued';

	return `https://api.test/${queueId}/${String(call)}`;
}

function callOf(url: string | undefined): number {
	return Number(url?.split('/').at(-1));
}

function queueIdOf(url: string | undefined): string | undefined {
	return url?.split('/').at(-2);
}

function dropQueued(session: Session): void {
	session.tally.eventsDropped += session.element.events.length;
	session.element.events = [];
}

// Mirrors `audio-engine.ts` by hand, so a change to its load, play, pause or reset lands here too
function createElementDouble(session: () => Session) {
	function emit(): AudioEngineCallbacks {
		const { callbacks } = session().element;
		if (!callbacks) throw new Error('The engine reported before it was created');

		return callbacks;
	}

	// An unsupported source can't play, and the engine ignores that rejection
	async function play(): Promise<void> {
		const { element, tally } = session();

		if (!element.isPaused || element.failure === 'unsupported') return;

		if (element.isRefusing) {
			element.isRefusing = false;
			tally.refusals += 1;
			await Promise.resolve();
			emit().onStatus('paused');
			return;
		}

		element.isPaused = false;
		queue(element, { kind: element.isReady ? 'playing' : 'waiting' });
	}

	const engine: AudioEngine = {
		canPlay: (type) => type !== declinedType,
		currentTime: () => 0,
		element: document.createElement('audio'),
		// `load()` pauses the element without firing `pause`, even when it had no source
		load: async ({ src }) => {
			const { element } = session();

			dropQueued(session());
			Object.assign(element, { failure: undefined, isPaused: true, isReady: false, src });

			if (emit().isPaused()) {
				emit().onStatus('paused');
				return;
			}

			emit().onStatus('loading');
			await play();
		},
		pause: () => {
			pauseElement(session().element);
		},
		play,
		reset: () => {
			dropQueued(session());
			Object.assign(session().element, {
				failure: undefined,
				isPaused: true,
				isReady: false,
				src: undefined,
			});
		},
		seek: vi.fn(),
		setMuted: vi.fn(),
		setVolume: vi.fn(),
	};

	return {
		createEngine: (callbacks: AudioEngineCallbacks) => {
			session().element.callbacks = callbacks;

			return engine;
		},
		emit,
	};
}

function openSession(
	scheduler: fc.Scheduler,
	answerCycle: ReadonlyArray<Answer>,
	tally: Tally,
): Session {
	const element: ElementDouble = {
		events: [],
		failure: undefined,
		isPaused: true,
		isReady: false,
		isRefusing: false,
		src: undefined,
	};
	const { createEngine, emit } = createElementDouble(() => session);
	const store = createWritablePlayerStore({ createEngine, storage: createMemoryStorage() });
	const session: Session = {
		answerOf: (call) => answerCycle[call % answerCycle.length] ?? 'ok',
		calls: 0,
		element,
		emit,
		isDeliveringError: false,
		mostRetriesInChain: 0,
		retriesInChain: 0,
		scheduler,
		store,
		tally,
	};
	const resolve = scheduler.scheduleFunction((track: Track, call: number) =>
		resolutions[session.answerOf(call)](sourceUrl(track, call)),
	);

	async function answered(track: Track, call: number): Promise<StreamResolution> {
		try {
			return await resolve(track, call);
		} finally {
			if (call !== session.calls) tally.staleAnswers += 1;
		}
	}

	store.getState().configure({
		urls: {
			stream: (track) => {
				session.calls += 1;
				session.retriesInChain = session.isDeliveringError ? session.retriesInChain + 1 : 0;
				if (session.retriesInChain > 0) tally.retries += 1;
				// Checked after the step, since the controller's catch would swallow a throw from here
				session.mostRetriesInChain = Math.max(session.mostRetriesInChain, session.retriesInChain);

				return answered(track, session.calls);
			},
		},
	});

	return session;
}

function shownQueueId({ store }: Session): string | undefined {
	return loadedTrack(store.getState())?.queueId;
}

function playbackSnapshot({ element, store }: Session) {
	const { currentIndex, isPaused, playbackError, status } = store.getState();

	return {
		currentIndex,
		elementPaused: element.isPaused,
		isPaused,
		playbackError,
		src: element.src,
		status,
	};
}

// Deeper than the controller's longest chain of awaits, the resolve and then the load
async function settleMicrotasks(): Promise<void> {
	for (let hop = 0; hop < 8; hop += 1) await Promise.resolve();
}

interface ExpectedFailure {
	callsBefore: number;
	isDeclined: boolean;
	isOwedRetry: boolean;
}

// Read before the step, while the element still holds the source that fails
function expectedFailure({ answerOf, calls, element, retriesInChain }: Session, step: Step) {
	const [event] = element.events;
	if (step.kind !== 'element-reports' || event?.kind !== 'error') return;

	return {
		callsBefore: calls,
		isDeclined: event.stage === 'unsupported' && answerOf(callOf(element.src)) === 'declined',
		isOwedRetry: retriesInChain === 0,
	} satisfies ExpectedFailure;
}

function expectFailureHandled(
	session: Session,
	{ callsBefore, isDeclined, isOwedRetry }: ExpectedFailure,
): void {
	const { status } = session.store.getState();

	if (isDeclined) {
		session.tally.unplayable += 1;
		expect(status, 'a declined type failed as unsupported without ending unplayable').toBe(
			'unplayable',
		);
		return;
	}

	if (isOwedRetry) {
		expect(session.calls, 'a first failure since playback was not re-resolved').toBe(
			callsBefore + 1,
		);
		return;
	}

	session.tally.errorsShown += 1;
	expect(['error', 'unplayable'], 'a second failure in a chain showed no error').toContain(status);
}

function expectElementOnShownTrack(session: Session): void {
	const { element, store } = session;
	const { status } = store.getState();

	expect(
		queueIdOf(element.src) ?? shownQueueId(session),
		'the element holds a track the bar does not show',
	).toBe(shownQueueId(session));

	if (!isTerminalStatus(status)) return;

	session.tally.terminalHeld += 1;
	expect(element.src, `the element still holds a source at ${status}`).toBeUndefined();
}

async function runStep(session: Session, step: Step): Promise<void> {
	const { tally } = session;
	const staleBefore = tally.staleAnswers;
	const before = playbackSnapshot(session);
	const failure = expectedFailure(session, step);

	await stepActions[step.kind](session, step);
	await settleMicrotasks();

	if (tally.staleAnswers > staleBefore) {
		expect(playbackSnapshot(session), 'a stale answer changed the player').toStrictEqual(before);
	}

	expect(session.mostRetriesInChain, 'a failure re-resolved more than once').toBeLessThanOrEqual(1);

	if (failure) expectFailureHandled(session, failure);

	expectElementOnShownTrack(session);
}

function isBuffering({ element }: Session): boolean {
	return (
		element.src !== undefined &&
		!element.isPaused &&
		!element.isReady &&
		element.failure === undefined
	);
}

async function settle(session: Session): Promise<void> {
	for (let round = 0; round < 50; round += 1) {
		await session.scheduler.waitIdle();
		await settleMicrotasks();

		if (session.element.events.length > 0) {
			deliver(session);
		} else if (isBuffering(session)) {
			stepActions['element-buffers'](session);
		} else if (session.scheduler.count() === 0) {
			return;
		}

		await settleMicrotasks();
	}

	throw new Error('The player never settled');
}

function expectSettledIntent(session: Session): void {
	const { element, store, tally } = session;
	const { isPaused, status } = store.getState();

	expect(status === 'loading' && isPaused, 'the bar settled loading while paused').toBe(false);
	expect(
		status === 'playing' && element.isPaused,
		'the bar settled playing with the element paused',
	).toBe(false);

	if (isPaused) {
		tally.settledPaused += 1;
		expect(element.isPaused, 'the bar shows a pause the element ignores').toBe(true);
		return;
	}

	if (isTerminalStatus(status)) return;

	tally.settledPlaying += 1;
	expect(queueIdOf(element.src), 'a play intent settled with nothing loaded').toBe(
		shownQueueId(session),
	);
	expect(element.isPaused, 'a play intent settled with the element held paused').toBe(false);
}

function isEveryPathReached(tally: Tally): boolean {
	return Object.values(tally).every((count) => count > 0);
}

function keepsElementOnShownTrack(tally: Tally) {
	return fc.asyncProperty(
		fc.scheduler(),
		steps,
		answers,
		async (scheduler, sessionSteps, answerCycle) => {
			const session = openSession(scheduler, answerCycle, tally);

			for (const step of sessionSteps) await runStep(session, step);

			await settle(session);

			expectElementOnShownTrack(session);
			expectSettledIntent(session);
		},
	);
}

// About 1 round in 40 never reaches `errorsShown` or `unplayable`, so a miss gets fresh seeds before it fails
const coverageRounds = 5;

test(
	'presses, answers and element events in any order keep the element on the track the bar shows',
	{ timeout: 30_000 },
	async () => {
		const tally: Tally = {
			errorsShown: 0,
			eventsDropped: 0,
			refusals: 0,
			retries: 0,
			settledPaused: 0,
			settledPlaying: 0,
			staleAnswers: 0,
			terminalHeld: 0,
			unplayable: 0,
		};

		for (let round = 0; round < coverageRounds && !isEveryPathReached(tally); round += 1) {
			await fc.assert(keepsElementOnShownTrack(tally), { numRuns: 2000 });
		}

		for (const [name, count] of Object.entries(tally)) {
			expect(count, `no run reached ${name}`).toBeGreaterThan(0);
		}
	},
);
