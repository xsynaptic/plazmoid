import type { StoreApi } from 'zustand/vanilla';

import { fc } from '@fast-check/vitest';
import { expect, test, vi } from 'vitest';

import type { AudioEngine, AudioEngineCallbacks } from '#engine/audio-engine.ts';
import type { PlayerStore } from '#store/player-types.ts';
import type { PlaybackErrorStage, QueuedTrack, StreamResolution, Track } from '#types.ts';

import { snapshotMedia } from '#engine/audio-engine.ts';
import { createMemoryStorage } from '#lib/storage.ts';
import { nextInOrder } from '#queue/queue.ts';
import { isTerminalStatus } from '#store/playback-controller.ts';
import { createWritablePlayerStore } from '#store/player-store.ts';
import { loadedTrack } from '#store/selectors.ts';
import { makeTrack } from '#test/player-store.ts';

type Answer = keyof typeof resolutions;

type DeckEvent =
	| { kind: 'ended' | 'pause' | 'playing' | 'timeupdate' | 'waiting' }
	| { kind: 'error'; stage: FailureStage };

// As in a browser, events wait in a queue, and `load()` throws away whatever is still waiting
interface DeckDouble {
	events: Array<DeckEvent>;
	// A media error aborts the fetch, so a source fails at most once until the next `load()`
	failure: FailureStage | undefined;
	isNearEnd: boolean;
	isPaused: boolean;
	// Makes the next `play()` fail the way autoplay rules refuse one; per element, as WebKit grants playback
	isRefusing: boolean;
	readyState: (typeof readyStates)[keyof typeof readyStates];
	src: string | undefined;
}

interface Decks {
	active: DeckDouble;
	idle: DeckDouble;
}

type FailureStage = Exclude<PlaybackErrorStage, 'resolve'>;

interface Session {
	answerOf: (call: number) => Answer;
	callbacks?: AudioEngineCallbacks;
	calls: number;
	decks: Decks;
	emit: () => AudioEngineCallbacks;
	// Lets the stream resolver tell a retry after an error from any other load
	isDeliveringError: boolean;
	latched: WeakSet<QueuedTrack>;
	latestLoadCall: number;
	latestPrepareCall: number;
	mostRetriesInChain: number;
	// Checked after the step, since the preparation's catch would swallow a throw from the resolver
	reasked: boolean;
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
	crossings: number;
	errorsShown: number;
	eventsDropped: number;
	prepareFailures: number;
	refusals: number;
	refusedCrossings: number;
	retries: number;
	settledPaused: number;
	settledPlaying: number;
	staleAnswers: number;
	terminalHeld: number;
	unplayable: number;
}

const catalog = ['a', 'b', 'c', 'd'].map(makeTrack);
const audio = document.createElement('audio');
const release = catalog.slice(0, 3);
const declinedType = 'audio/x-declined';

const readyStates = { enough: 4, metadata: 1, nothing: 0 } as const;

const resolutions = {
	capped: () => Promise.resolve({ status: 'capped' }),
	declined: (url) => Promise.resolve({ sources: [{ type: declinedType, url }], status: 'ok' }),
	empty: () => Promise.resolve({ sources: [], status: 'ok' }),
	ok: (url) => Promise.resolve({ sources: [{ url }], status: 'ok' }),
	reject: () => Promise.reject(new Error('The resolver is down')),
} satisfies Record<string, (url: string) => Promise<StreamResolution>>;

function queue(deck: DeckDouble, event: DeckEvent): void {
	deck.events.push(event);
}

function dropQueued(session: Session, deck: DeckDouble): void {
	session.tally.eventsDropped += deck.events.length;
	deck.events = [];
}

function sourceDeck(session: Session, deck: DeckDouble, src: string | undefined): void {
	dropQueued(session, deck);
	Object.assign(deck, {
		failure: undefined,
		isNearEnd: false,
		isPaused: true,
		readyState: readyStates.nothing,
		src,
	});
}

// A failure leaves the metadata it had, as the model's decks keep `meta`
function failDeck(deck: DeckDouble, stage: FailureStage): void {
	deck.failure = stage;
	deck.readyState = Math.min(deck.readyState, readyStates.metadata) as DeckDouble['readyState'];
	queue(deck, { kind: 'error', stage });
}

// The idle deck reports only a failure, which belongs to the preload; the engine empties it first
function deliverIdle(session: Session): void {
	const { decks, store, tally } = session;
	const event = decks.idle.events.shift();
	if (event?.kind !== 'error') return;

	const queueId = queueIdOf(decks.idle.src);
	const track = store.getState().queue.find((queued) => queued.queueId === queueId);

	if (track) session.latched.add(track);
	tally.prepareFailures += 1;
	sourceDeck(session, decks.idle, undefined);
	session.emit().onPrepareError({ ...snapshotMedia(audio), kind: 'media-error', message: '' });
}

function deliver(session: Session): void {
	const event = session.decks.active.events.shift();
	if (!event) return;

	const callbacks = session.emit();

	switch (event.kind) {
		// The engine ignores the `pause` the browser fires with it
		case 'ended': {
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
		case 'timeupdate': {
			callbacks.onTime(1);
			return;
		}
		case 'waiting': {
			callbacks.onStatus('loading');
			return;
		}
	}
}

function pauseDeck(deck: DeckDouble): void {
	if (deck.isPaused) return;

	deck.isPaused = true;
	queue(deck, { kind: 'pause' });
}

const stepActions = {
	clear: ({ store }) => {
		store.getState().clearQueue();
	},
	'element-buffers': ({ decks: { active } }) => {
		if (
			active.src === undefined ||
			active.readyState === readyStates.enough ||
			active.failure !== undefined
		) {
			return;
		}

		active.readyState = readyStates.enough;
		if (!active.isPaused) queue(active, { kind: 'playing' });
	},
	'element-ends': ({ decks: { active } }) => {
		if (active.readyState !== readyStates.enough || active.isPaused) return;

		active.isPaused = true;
		queue(active, { kind: 'ended' });
	},
	// A failed element doesn't pause itself
	'element-fails': ({ decks: { active } }, { stage }) => {
		if (active.src === undefined || active.failure !== undefined) return;

		failDeck(active, stage);
	},
	'element-nears-end': ({ decks: { active } }) => {
		if (active.readyState !== readyStates.enough || active.isPaused) return;

		active.isNearEnd = true;
		queue(active, { kind: 'timeupdate' });
	},
	'element-refuses-play': ({ decks }) => {
		decks.active.isRefusing = true;
	},
	'element-reports': (session) => {
		deliver(session);
	},
	'element-stalls': ({ decks: { active } }) => {
		if (active.readyState !== readyStates.enough || active.isPaused) return;

		active.readyState = readyStates.metadata;
		queue(active, { kind: 'waiting' });
	},
	'element-system-pause': ({ decks }) => {
		pauseDeck(decks.active);
	},
	'idle-buffers': ({ decks: { idle } }) => {
		if (idle.src === undefined || idle.failure !== undefined) return;

		idle.readyState =
			idle.readyState === readyStates.nothing ? readyStates.metadata : readyStates.enough;
	},
	'idle-fails': ({ decks: { idle } }, { stage }) => {
		if (idle.src === undefined || idle.failure !== undefined) return;

		failDeck(idle, stage);
	},
	'idle-refuses-play': ({ decks }) => {
		decks.idle.isRefusing = true;
	},
	'idle-reports': (session) => {
		deliverIdle(session);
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
	queue: ({ store }, { at }) => {
		const track = catalog[at];

		if (track) store.getState().queueTracks([track]);
	},
	remove: ({ store }, { at }) => {
		store.getState().removeAt(at);
	},
	resolve: async ({ scheduler }) => {
		if (scheduler.count() > 0) await scheduler.waitNext(1);
	},
	// Lets every answer and event land, so later steps start from a deck playing more often
	settle: (session) => settle(session),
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
				'play-at',
				'play-queue',
				'play-track',
				'previous',
				'queue',
				'remove',
				'sort',
			),
			kinds(3, 'pause', 'play', 'toggle'),
			kinds(2, 'next', 'settle'),
			kinds(1, 'element-ends', 'element-refuses-play', 'element-stalls', 'element-system-pause'),
			kinds(2, 'element-buffers', 'element-fails'),
			kinds(3, 'element-nears-end', 'idle-buffers'),
			kinds(1, 'idle-fails', 'idle-refuses-play', 'idle-reports'),
			kinds(5, 'element-reports'),
			kinds(3, 'resolve'),
		),
		stage: fc.constantFrom('decode' as const, 'network' as const, 'unsupported' as const),
		to: fc.nat({ max: 3 }),
	}),
	{ maxLength: 80, minLength: 1, size: 'max' },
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

// Mirrors `audio-engine.ts` by hand, so a change to its load, play, pause, reset or crossing lands here too
function createEngineDouble(session: () => Session) {
	function emit(): AudioEngineCallbacks {
		const { callbacks } = session();
		if (!callbacks) throw new Error('The engine reported before it was created');

		return callbacks;
	}

	// An unsupported source can't play, and the engine ignores that rejection
	async function playDeck(deck: DeckDouble): Promise<'refused' | undefined> {
		if (!deck.isPaused || deck.failure === 'unsupported') return;

		if (deck.isRefusing) {
			deck.isRefusing = false;
			session().tally.refusals += 1;
			await Promise.resolve();
			return 'refused';
		}

		deck.isPaused = false;
		queue(deck, { kind: deck.readyState === readyStates.enough ? 'playing' : 'waiting' });
		return;
	}

	async function play(): Promise<void> {
		const { decks } = session();
		const deck = decks.active;

		if ((await playDeck(deck)) === 'refused' && deck === decks.active) emit().onStatus('paused');
	}

	// `load()` pauses the element without firing `pause`, even when it had no source
	async function source(src: string): Promise<void> {
		sourceDeck(session(), session().decks.active, src);

		if (emit().isPaused()) {
			emit().onStatus('paused');
			return;
		}

		emit().onStatus('loading');
		await play();
	}

	function swap(): void {
		const { decks } = session();

		const { active, idle } = decks;

		decks.active = idle;
		decks.idle = active;
	}

	async function playCrossed(incoming: DeckDouble): Promise<void> {
		if ((await playDeck(incoming)) !== 'refused') return;

		const { src } = incoming;
		if (src === undefined || incoming !== session().decks.active) return;

		session().tally.refusedCrossings += 1;
		emit().onRefusedCrossing();
		swap();
		sourceDeck(session(), incoming, undefined);
		await source(src);
	}

	const engine: AudioEngine = {
		canPlay: (type) => type !== declinedType,
		cross: () => {
			const { decks, tally } = session();
			const { active: outgoing, idle: incoming } = decks;

			if (incoming.readyState === readyStates.nothing || incoming.src === undefined) return;

			swap();
			sourceDeck(session(), outgoing, undefined);
			// A crossing opens a new load chain, as a press does
			session().retriesInChain = 0;
			tally.crossings += 1;
			void playCrossed(incoming);

			return { durationSeconds: undefined, isReady: incoming.readyState === readyStates.enough };
		},
		currentTime: () => 0,
		element: () => audio,
		isNearEnd: () => session().decks.active.isNearEnd,
		load: ({ src }) => source(src),
		pause: () => {
			pauseDeck(session().decks.active);
		},
		play,
		prepare: (src) => {
			sourceDeck(session(), session().decks.idle, src);
		},
		reset: () => {
			const { decks } = session();

			sourceDeck(session(), decks.active, undefined);
			sourceDeck(session(), decks.idle, undefined);
		},
		seek: vi.fn(),
		setMuted: vi.fn(),
		setVolume: vi.fn(),
	};

	return {
		createEngine: (callbacks: AudioEngineCallbacks) => {
			session().callbacks = callbacks;

			return engine;
		},
		emit,
	};
}

function createDeckDouble(): DeckDouble {
	return {
		events: [],
		failure: undefined,
		isNearEnd: false,
		isPaused: true,
		isRefusing: false,
		readyState: readyStates.nothing,
		src: undefined,
	};
}

function openSession(
	scheduler: fc.Scheduler,
	answerCycle: ReadonlyArray<Answer>,
	tally: Tally,
): Session {
	const { createEngine, emit } = createEngineDouble(() => session);
	const store = createWritablePlayerStore({ createEngine, storage: createMemoryStorage() });
	const session: Session = {
		answerOf: (call) => answerCycle[call % answerCycle.length] ?? 'ok',
		calls: 0,
		decks: { active: createDeckDouble(), idle: createDeckDouble() },
		emit,
		isDeliveringError: false,
		latched: new WeakSet(),
		latestLoadCall: 0,
		latestPrepareCall: 0,
		mostRetriesInChain: 0,
		reasked: false,
		retriesInChain: 0,
		scheduler,
		store,
		tally,
	};
	const resolve = scheduler.scheduleFunction((track: Track, call: number) =>
		resolutions[session.answerOf(call)](sourceUrl(track, call)),
	);

	async function loadAnswered(track: Track, call: number): Promise<StreamResolution> {
		try {
			return await resolve(track, call);
		} finally {
			if (call !== session.latestLoadCall) tally.staleAnswers += 1;
		}
	}

	// Current while it is the latest prepare and its track still shows as prepared, which a drop clears
	async function prepareAnswered(track: QueuedTrack, call: number): Promise<StreamResolution> {
		const isCurrent = () =>
			call === session.latestPrepareCall && store.getState().preparedQueueId === track.queueId;

		try {
			const resolution = await resolve(track, call);

			if (isCurrent() && (resolution.status === 'capped' || resolution.sources.length === 0)) {
				session.latched.add(track);
			}

			return resolution;
		} catch (error) {
			if (isCurrent()) session.latched.add(track);
			throw error;
		}
	}

	function onLoadCall(track: Track, call: number): Promise<StreamResolution> {
		session.latestLoadCall = call;
		session.retriesInChain = session.isDeliveringError ? session.retriesInChain + 1 : 0;
		if (session.retriesInChain > 0) tally.retries += 1;
		// Checked after the step, since the controller's catch would swallow a throw from here
		session.mostRetriesInChain = Math.max(session.mostRetriesInChain, session.retriesInChain);

		return loadAnswered(track, call);
	}

	// Queued from the start, so most runs have a next track to prepare and cross onto
	store.getState().loadQueue(release);
	store.getState().configure({
		urls: {
			// A load positions the store on its track before it resolves; a prepare asks for the next one
			stream: (track) => {
				session.calls += 1;

				const queued = track as QueuedTrack;
				if (queued.queueId === shownQueueId(session)) return onLoadCall(track, session.calls);

				if (session.latched.has(queued)) session.reasked = true;
				session.latestPrepareCall = session.calls;

				return prepareAnswered(queued, session.calls);
			},
		},
	});

	return session;
}

function shownQueueId({ store }: Session): string | undefined {
	return loadedTrack(store.getState())?.queueId;
}

function playbackSnapshot({ decks: { active }, store }: Session) {
	const { currentIndex, isPaused, playbackError, status } = store.getState();

	return {
		currentIndex,
		elementPaused: active.isPaused,
		isPaused,
		playbackError,
		src: active.src,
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
function expectedFailure(
	{ answerOf, calls, decks: { active }, retriesInChain }: Session,
	step: Step,
) {
	const [event] = active.events;
	if (step.kind !== 'element-reports' || event?.kind !== 'error') return;

	return {
		callsBefore: calls,
		isDeclined: event.stage === 'unsupported' && answerOf(callOf(active.src)) === 'declined',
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

function nextQueueId({ store }: Session): string | undefined {
	const { currentIndex, playOrder, queue } = store.getState();
	if (currentIndex === undefined) return undefined;

	const nextIndex = nextInOrder(playOrder, currentIndex);

	return nextIndex === undefined ? undefined : queue[nextIndex]?.queueId;
}

function expectDecksOnTheirTracks(session: Session): void {
	const {
		decks: { active, idle },
		store,
	} = session;
	const { status } = store.getState();

	expect(
		queueIdOf(active.src) ?? shownQueueId(session),
		'the active deck holds a track the bar does not show',
	).toBe(shownQueueId(session));
	expect(
		queueIdOf(idle.src) ?? nextQueueId(session),
		'the idle deck holds a track next would not play',
	).toBe(nextQueueId(session));
	expect(idle.isPaused, 'the idle deck plays').toBe(true);
	expect(session.reasked, 'a preload that failed was asked for again').toBe(false);

	if (!isTerminalStatus(status)) return;

	session.tally.terminalHeld += 1;
	expect(active.src, `the active deck still holds a source at ${status}`).toBeUndefined();
	expect(idle.src, `the idle deck still holds a source at ${status}`).toBeUndefined();
}

async function runStep(session: Session, step: Step): Promise<void> {
	const { tally } = session;
	const staleBefore = tally.staleAnswers;
	const before = playbackSnapshot(session);
	const failure = expectedFailure(session, step);

	await stepActions[step.kind](session, step);
	await settleMicrotasks();

	// A settle lets the current answer land beside the stale ones
	if (step.kind !== 'settle' && tally.staleAnswers > staleBefore) {
		expect(playbackSnapshot(session), 'a stale answer changed the player').toStrictEqual(before);
	}

	expect(session.mostRetriesInChain, 'a failure re-resolved more than once').toBeLessThanOrEqual(1);

	if (failure) expectFailureHandled(session, failure);

	expectDecksOnTheirTracks(session);
}

function isBuffering({ decks: { active } }: Session): boolean {
	return (
		active.src !== undefined &&
		!active.isPaused &&
		active.readyState !== readyStates.enough &&
		active.failure === undefined
	);
}

function isIdleBuffering({ decks: { idle } }: Session): boolean {
	return (
		idle.src !== undefined && idle.readyState !== readyStates.enough && idle.failure === undefined
	);
}

async function settle(session: Session): Promise<void> {
	for (let round = 0; round < 50; round += 1) {
		await session.scheduler.waitIdle();
		await settleMicrotasks();

		if (session.decks.active.events.length > 0) {
			deliver(session);
		} else if (session.decks.idle.events.length > 0) {
			deliverIdle(session);
		} else if (isBuffering(session)) {
			stepActions['element-buffers'](session);
		} else if (isIdleBuffering(session)) {
			stepActions['idle-buffers'](session);
		} else if (session.scheduler.count() === 0) {
			return;
		}

		await settleMicrotasks();
	}

	throw new Error('The player never settled');
}

function expectSettledIntent(session: Session): void {
	const {
		decks: { active: element },
		store,
		tally,
	} = session;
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

			expectDecksOnTheirTracks(session);
			expectSettledIntent(session);
		},
	);
}

// About 1 round in 40 never reaches `errorsShown` or `unplayable`, so a miss gets fresh seeds before it fails
const coverageRounds = 5;

test(
	'presses, answers and deck events in any order keep each deck on its track',
	{ timeout: 30_000 },
	async () => {
		const tally: Tally = {
			crossings: 0,
			errorsShown: 0,
			eventsDropped: 0,
			prepareFailures: 0,
			refusals: 0,
			refusedCrossings: 0,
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
