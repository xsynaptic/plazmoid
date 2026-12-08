import type { StoreApi } from 'zustand/vanilla';

import type { AudioEngine, AudioEngineCallbacks, CreateAudioEngine } from '#engine/audio-engine.ts';
import type { NextPreparation, PickedSource } from '#store/next-preparation.ts';
import type { PlayerStore } from '#store/player-types.ts';
import type {
	EngineDiagnostic,
	PlaybackErrorStage,
	PlayerStatus,
	QueuedTrack,
	StreamResolution,
} from '#types.ts';

import { snapshotMedia } from '#engine/audio-engine.ts';
import { toDurationSeconds } from '#queue/queue.ts';
import { createCrossingWatch } from '#store/crossing-watch.ts';
import { createNextPreparation } from '#store/next-preparation.ts';
import { pickSource, resolveStream } from '#store/pick-source.ts';
import { isAwaitingPlayback, loadedTrack } from '#store/selectors.ts';

export type TerminalStatus = 'capped' | 'error' | 'unplayable';

// Nothing worth resuming stays in the engine after any of these
const terminalStatuses: ReadonlySet<PlayerStatus> = new Set<TerminalStatus>([
	'capped',
	'error',
	'unplayable',
]);

const unplayableState = { isPaused: true, status: 'unplayable' } satisfies Partial<PlayerStore>;

export interface PlaybackController {
	// `undefined` unless the engine holds the loaded track, since a restored queue stands where the element does not
	currentTime: () => number | undefined;
	loadIndex: (index: number, shouldAutoplay: boolean, options?: LoadOptions) => void;
	mediaElement: () => HTMLMediaElement | undefined;
	// Clears the intent, which stops a load short of playing wherever it has got to
	pause: () => void;
	play: () => void;
	seek: (seconds: number) => void;
	syncVolume: () => void;
	// Whatever resolve is in flight answers into nothing rather than reloading what was dropped
	unload: () => void;
}

type CrossingWatch = ReturnType<typeof createCrossingWatch>;

type Diagnostics = ReturnType<typeof createDiagnostics>;

// One trip through resolve then load; a late answer is spotted by comparing identity, so this is updated in place
interface LoadAttempt {
	// True from a re-resolve until playback starts, which can happen before the re-resolve answers
	isRetry: boolean;
	source: AttemptSource;
}

type AttemptSource = PickedSource | { kind: 'resolving' };

interface LoadOptions {
	isRetry?: boolean;
	resumeAtSeconds?: number;
}

type PressOutcome = 'ignore' | 'resume' | { index: number; resumeAtSeconds: number };

interface Held {
	// Created on the first action that needs it, inside a user gesture and on the client
	engine: AudioEngine | undefined;
	// By queue id rather than by index, which a removal or a reorder shifts under the loaded track
	loadedQueueId: string | undefined;
	loading: LoadAttempt | undefined;
}

export function createPlaybackController(
	api: StoreApi<PlayerStore>,
	createEngine: CreateAudioEngine,
): PlaybackController {
	const { getState: get, setState: set } = api;
	const held: Held = { engine: undefined, loadedQueueId: undefined, loading: undefined };
	const diagnostics = createDiagnostics(api, () => held.loading);
	const crossings = createCrossingWatch(diagnostics.report);
	const preparation = createNextPreparation({
		api,
		engine: () => held.engine,
		report: diagnostics.reportFor,
	});

	function ensureEngine(): AudioEngine {
		if (held.engine) return held.engine;

		const engine = createEngine(
			toEngineCallbacks({
				api,
				crossings,
				diagnostics,
				onError: onEngineError,
				onPlaying: onEnginePlaying,
				onPrepareError: preparation.onError,
				onTime: prepareNext,
			}),
		);

		held.engine = engine;
		syncLevel(engine, get());

		return engine;
	}

	// Only while the active deck plays the shown track, whose end the window is measured against
	function prepareNext(): void {
		if (isPlayingShown(held, get())) preparation.prepare();
	}

	function resetEngine(): void {
		held.engine?.reset();
		preparation.forget();
	}

	const { fail, onEngineError, onEnginePlaying } = createRetryPolicy({
		api,
		crossings,
		diagnostics,
		held,
		loadIndex,
		resetEngine,
	});

	// The synchronous half of a load: everything autoplay policy requires to happen inside the gesture
	function loadIndex(
		index: number,
		shouldAutoplay: boolean,
		{ isRetry = false, resumeAtSeconds = 0 }: LoadOptions = {},
	): void {
		const { queue, urls } = get();
		const track = queue[index];
		if (!track || urls === undefined) return;

		const activeEngine = ensureEngine();
		const options = { isRetry, resumeAtSeconds, shouldAutoplay };

		if (
			didCross({ api, crossings, engine: activeEngine, held, index, options, preparation, track })
		) {
			return;
		}

		crossings.loaded('cold');

		set(loadingState({ index, resumeAtSeconds, shouldAutoplay, track }));

		// Silenced before the next track resolves, so nothing on screen disagrees with what is heard
		if (isSwitch(held.loadedQueueId, track.queueId)) resetEngine();

		const attempt: LoadAttempt = { isRetry, source: { kind: 'resolving' } };

		held.loading = attempt;
		held.loadedQueueId = track.queueId;

		void streamIntoEngine({
			attempt,
			engine: activeEngine,
			isCurrent: () => held.loading === attempt,
			onCapped: () => {
				resetEngine();
				set({ isPaused: true, status: 'capped' });
			},
			onFail: () => {
				fail('resolve');
			},
			readPosition: () => get().currentTimeSeconds,
			stream: () => resolveStream(urls, track),
		});
	}

	return {
		...createTransport({ api, crossings, ensureEngine, held, loadIndex }),
		loadIndex,
		unload() {
			crossings.cancel();
			resetEngine();
			held.loading = undefined;
			held.loadedQueueId = undefined;
			set({ currentTimeSeconds: 0, isPaused: true, status: 'idle' });
		},
	};
}

// A load from the start that plays takes the idle deck's copy when it holds this very track, written as a load writes it
function didCross({
	api,
	crossings,
	engine,
	held,
	index,
	options,
	preparation,
	track,
}: {
	api: StoreApi<PlayerStore>;
	crossings: CrossingWatch;
	engine: AudioEngine;
	held: Held;
	index: number;
	options: Required<LoadOptions> & { shouldAutoplay: boolean };
	preparation: NextPreparation;
	track: QueuedTrack;
}): boolean {
	if (!options.shouldAutoplay || options.isRetry || options.resumeAtSeconds > 0) return false;

	const source = preparation.sourceFor(track);
	if (source === undefined) return false;

	const crossed = engine.cross();
	if (crossed === undefined) return false;

	preparation.handOver();
	crossings.loaded(crossed.isReady ? 'ready' : 'buffering');
	held.loadedQueueId = track.queueId;
	held.loading = { isRetry: false, source };
	api.setState(crossedState({ crossed, index, track }));

	return true;
}

// One failure earns one re-resolve from where playback stood, since a resolved URL can go stale while the page sits open
function createRetryPolicy({
	api,
	crossings,
	diagnostics,
	held,
	loadIndex,
	resetEngine,
}: {
	api: StoreApi<PlayerStore>;
	crossings: CrossingWatch;
	diagnostics: Diagnostics;
	held: Held;
	loadIndex: PlaybackController['loadIndex'];
	resetEngine: () => void;
}) {
	const { getState: get, setState: set } = api;

	// The element and the play promise can both report one failure; clearing the attempt makes the second a no-op
	function fail(stage: PlaybackErrorStage, isUnplayable = false): void {
		if (held.loading === undefined) return;

		held.loading = undefined;
		crossings.cancel();
		resetEngine();
		set(isUnplayable ? unplayableState : errorState(get(), stage));
	}

	return {
		fail,
		onEngineError: (stage: PlaybackErrorStage) => {
			const { currentIndex, currentTimeSeconds, isPaused } = get();
			const { loading } = held;

			const isUnplayable = stage === 'unsupported' && isTypeDeclined(loading);

			if (!isUnplayable && currentIndex !== undefined && loading && !loading.isRetry) {
				diagnostics.retrying(stage);
				loadIndex(currentIndex, !isPaused, {
					isRetry: true,
					resumeAtSeconds: currentTimeSeconds,
				});
				return;
			}

			fail(stage, isUnplayable);
		},
		// A load that reached playback closes its attempt chain, so a later failure earns a re-resolve of its own
		onEnginePlaying: () => {
			if (held.engine) {
				diagnostics.playing(held.engine.element());
				crossings.playing(held.engine.element());
			}

			if (held.loading) held.loading.isRetry = false;
		},
	};
}

function createTransport({
	api,
	crossings,
	ensureEngine,
	held,
	loadIndex,
}: {
	api: StoreApi<PlayerStore>;
	crossings: CrossingWatch;
	ensureEngine: () => AudioEngine;
	held: Held;
	loadIndex: PlaybackController['loadIndex'];
}): Omit<PlaybackController, 'loadIndex' | 'unload'> {
	const { getState: get, setState: set } = api;

	return {
		currentTime: () => heldTime(held.engine, get(), held.loadedQueueId),
		mediaElement: () => held.engine?.element(),

		pause: () => {
			crossings.cancel();
			set(pausedState(get().status));
			held.engine?.pause();
		},

		play: () => {
			const press = pressOutcome(get(), held.loadedQueueId);
			if (press === 'ignore') return;

			if (press === 'resume') {
				set(resumedState(held.loading));
				void ensureEngine().play();
				return;
			}

			loadIndex(press.index, true, { resumeAtSeconds: press.resumeAtSeconds });
		},

		seek: (seconds) => {
			ensureEngine().seek(seconds);
		},

		syncVolume() {
			if (held.engine) syncLevel(held.engine, get());
		},
	};
}

// Every kind happens with a track loaded, so a report without one has nothing to pin it to
function createDiagnostics(api: StoreApi<PlayerStore>, attempt: () => LoadAttempt | undefined) {
	let retriedStage: PlaybackErrorStage | undefined;

	function reportFor(trackId: string, diagnostic: EngineDiagnostic): void {
		api.setState({ diagnostic: { ...diagnostic, isRetry: attempt()?.isRetry ?? false, trackId } });
	}

	function report(diagnostic: EngineDiagnostic): void {
		const trackId = loadedTrack(api.getState())?.trackId;
		if (trackId === undefined) return;

		reportFor(trackId, diagnostic);
	}

	return {
		// Read before the attempt chain closes, while the attempt still says it is the re-resolve
		playing: (element: HTMLMediaElement) => {
			if (retriedStage === undefined || attempt()?.isRetry !== true) return;

			report({ ...snapshotMedia(element), kind: 'retry-recovered', stage: retriedStage });
		},
		report,
		reportFor,
		retrying: (stage: PlaybackErrorStage) => {
			retriedStage = stage;
		},
	};
}

// Without a current track there is nothing to pin the failure to, so the status carries it alone
function errorState(state: PlayerStore, stage: PlaybackErrorStage) {
	const trackId = loadedTrack(state)?.trackId;

	return {
		isPaused: true,
		playbackError: trackId === undefined ? undefined : { stage, trackId },
		status: 'error',
	} satisfies Partial<PlayerStore>;
}

function heldTime(
	engine: AudioEngine | undefined,
	state: PlayerStore,
	loadedQueueId: string | undefined,
): number | undefined {
	if (loadedTrack(state)?.queueId !== loadedQueueId) return undefined;

	return engine?.currentTime();
}

function isPlayingShown(held: Held, state: PlayerStore): boolean {
	return (
		held.loading?.source.kind === 'picked' && loadedTrack(state)?.queueId === held.loadedQueueId
	);
}

function isTypeDeclined(attempt: LoadAttempt | undefined): boolean {
	return attempt?.source.kind === 'picked' && attempt.source.isTypeDeclined;
}

export function isTerminalStatus(status: PlayerStatus): status is TerminalStatus {
	return terminalStatuses.has(status);
}

function isSwitch(loadedQueueId: string | undefined, queueId: string): boolean {
	return loadedQueueId !== undefined && loadedQueueId !== queueId;
}

// A ready deck's own `playing` confirms the status the bar already shows, so a clean crossing never reads loading
function crossedState({
	crossed,
	index,
	track,
}: {
	crossed: NonNullable<ReturnType<AudioEngine['cross']>>;
	index: number;
	track: QueuedTrack;
}): Partial<PlayerStore> {
	return {
		currentIndex: index,
		currentTimeSeconds: 0,
		durationSeconds: crossed.durationSeconds ?? toDurationSeconds(track),
		isPaused: false,
		playbackError: undefined,
		preparedQueueId: undefined,
		...(crossed.isReady ? {} : { status: 'loading' }),
	};
}

// Positions the store on a track before anything has resolved; the duration is the queue's until metadata lands
function loadingState({
	index,
	resumeAtSeconds,
	shouldAutoplay,
	track,
}: {
	index: number;
	resumeAtSeconds: number;
	shouldAutoplay: boolean;
	track: QueuedTrack;
}) {
	return {
		currentIndex: index,
		currentTimeSeconds: resumeAtSeconds,
		durationSeconds: toDurationSeconds(track),
		isPaused: !shouldAutoplay,
		playbackError: undefined,
		status: shouldAutoplay ? 'loading' : 'paused',
	} satisfies Partial<PlayerStore>;
}

// A load stopped before the element holds anything reports no pause of its own
function pausedState(status: PlayerStatus) {
	return {
		isPaused: true,
		status: status === 'loading' ? 'paused' : status,
	} satisfies Partial<PlayerStore>;
}

function pressOutcome(state: PlayerStore, loadedQueueId: string | undefined): PressOutcome {
	if (state.currentIndex === undefined) {
		const first = state.playOrder[0];

		return first === undefined ? 'ignore' : { index: first, resumeAtSeconds: 0 };
	}

	if (isAwaitingPlayback(state)) return 'ignore';

	// A restored or stopped queue is positioned with nothing in the engine, so the press loads it where it stands
	if (isTerminalStatus(state.status) || loadedTrack(state)?.queueId !== loadedQueueId) {
		return { index: state.currentIndex, resumeAtSeconds: state.currentTimeSeconds };
	}

	return 'resume';
}

// A load paused while it resolved has nothing in the element to report `playing` or `waiting`
function resumedState(attempt: LoadAttempt | undefined): Partial<PlayerStore> {
	if (attempt?.source.kind === 'resolving') return { isPaused: false, status: 'loading' };

	return { isPaused: false };
}

// The asynchronous half of a load, which runs outside the gesture and may answer for an attempt that has since been dropped
async function streamIntoEngine({
	attempt,
	engine,
	isCurrent,
	onCapped,
	onFail,
	readPosition,
	stream,
}: {
	attempt: LoadAttempt;
	engine: AudioEngine;
	isCurrent: () => boolean;
	// Not retried: a re-resolve answers the same
	onCapped: () => void;
	onFail: () => void;
	// Read once the stream resolves, since a seek while it resolved moved the store and not the element
	readPosition: () => number;
	stream: () => Promise<StreamResolution>;
}): Promise<void> {
	try {
		const resolution = await stream();
		if (!isCurrent()) return;

		if (resolution.status === 'capped') {
			onCapped();
			return;
		}

		const picked = pickSource(resolution.sources, (type) => engine.canPlay(type));

		if (picked === undefined) {
			onFail();
			return;
		}

		attempt.source = { isTypeDeclined: picked.isTypeDeclined, kind: 'picked' };
		await engine.load({ resumeAtSeconds: readPosition(), src: picked.source.url });
	} catch {
		if (!isCurrent()) return;

		onFail();
	}
}

function syncLevel(
	engine: AudioEngine,
	{ isMuted, volume }: Pick<PlayerStore, 'isMuted' | 'volume'>,
): void {
	engine.setMuted(isMuted);
	engine.setVolume(volume);
}

// Every report but `onDiagnostic`, `onError`, `onPlaying` and `onPrepareError` is a state write; the retry policy is the caller's
function toEngineCallbacks({
	api,
	crossings,
	diagnostics,
	onError,
	onPlaying,
	onPrepareError,
	onTime,
}: {
	api: StoreApi<PlayerStore>;
	crossings: CrossingWatch;
	diagnostics: Diagnostics;
	onError: (stage: PlaybackErrorStage) => void;
	onPlaying: () => void;
	onPrepareError: (diagnostic: EngineDiagnostic) => void;
	onTime: () => void;
}): AudioEngineCallbacks {
	const { getState: get, setState: set } = api;

	return {
		isPaused: () => get().isPaused,
		onDiagnostic: diagnostics.report,
		onDuration: (durationSeconds) => {
			set({ durationSeconds });
		},
		onEnded: () => {
			crossings.ended();
			get().next();
		},
		onError,
		onPrepareError,
		onRefusedCrossing: crossings.refused,
		onStatus: (status) => {
			if (status === 'loading') {
				set({ status });
				return;
			}

			// An unload has already left nothing loaded
			if (status === 'paused' && get().status === 'idle') return;

			if (status === 'playing') onPlaying();

			// The intent follows the element, so a pause from the system or a headset reads as one
			set({ isPaused: status !== 'playing', status });
		},
		onTime: (currentTimeSeconds) => {
			set({ currentTimeSeconds });
			crossings.time(currentTimeSeconds, get().durationSeconds);
			onTime();
		},
	};
}
