import type { StoreApi } from 'zustand/vanilla';

import type { AudioEngine, AudioEngineCallbacks, CreateAudioEngine } from '#engine/audio-engine.ts';
import type { PlayerStore } from '#store/player-types.ts';
import type {
	EngineDiagnostic,
	PlaybackErrorStage,
	PlayerStatus,
	PlayerUrls,
	QueuedTrack,
	StreamResolution,
} from '#types.ts';

import { snapshotMedia } from '#engine/audio-engine.ts';
import { toDurationSeconds } from '#queue/queue.ts';
import { pickSource } from '#store/pick-source.ts';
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

type Diagnostics = ReturnType<typeof createDiagnostics>;

// One trip through resolve then load; a late answer is spotted by comparing identity, so this is updated in place
interface LoadAttempt {
	// True from a re-resolve until playback starts, which can happen before the re-resolve answers
	isRetry: boolean;
	source: AttemptSource;
}

type AttemptSource = { isTypeDeclined: boolean; kind: 'picked' } | { kind: 'resolving' };

interface LoadOptions {
	isRetry?: boolean;
	resumeAtSeconds?: number;
}

type PressOutcome = 'ignore' | 'resume' | { index: number; resumeAtSeconds: number };

export function createPlaybackController(
	api: StoreApi<PlayerStore>,
	createEngine: CreateAudioEngine,
): PlaybackController {
	const { getState: get, setState: set } = api;

	// Created on the first action that needs it, inside a user gesture and on the client
	let engine: AudioEngine | undefined;
	let loading: LoadAttempt | undefined;

	// By queue id rather than by index, which a removal or a reorder shifts under the loaded track
	let loadedQueueId: string | undefined;

	const diagnostics = createDiagnostics(api, () => loading);

	function ensureEngine(): AudioEngine {
		if (engine) return engine;

		engine = createEngine(
			toEngineCallbacks({ api, diagnostics, onError: onEngineError, onPlaying: onEnginePlaying }),
		);
		syncLevel(engine, get());

		return engine;
	}

	// A resolved URL can go stale while the page sits open, so one failure earns one re-resolve from where playback stood
	function onEngineError(stage: PlaybackErrorStage): void {
		const { currentIndex, currentTimeSeconds, isPaused } = get();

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
	}

	// A load that reached playback closes its attempt chain, so a later failure earns a re-resolve of its own
	function onEnginePlaying(): void {
		if (engine) diagnostics.playing(engine.element);
		if (loading) loading.isRetry = false;
	}

	// The element and the play promise can both report one failure; clearing the attempt makes the second a no-op
	function fail(stage: PlaybackErrorStage, isUnplayable = false): void {
		if (loading === undefined) return;

		loading = undefined;
		endAttempt(api, engine, isUnplayable ? unplayableState : errorState(get(), stage));
	}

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

		set(loadingState({ index, resumeAtSeconds, shouldAutoplay, track }));

		// Silenced before the next track resolves, so nothing on screen disagrees with what is heard
		if (isSwitch(loadedQueueId, track.queueId)) activeEngine.reset();

		const attempt: LoadAttempt = { isRetry, source: { kind: 'resolving' } };

		loading = attempt;
		loadedQueueId = track.queueId;

		void streamIntoEngine({
			attempt,
			engine: activeEngine,
			isCurrent: () => loading === attempt,
			onCapped: () => {
				endAttempt(api, activeEngine, { isPaused: true, status: 'capped' });
			},
			onFail: () => {
				fail('resolve');
			},
			readPosition: () => get().currentTimeSeconds,
			stream: () => resolveStream(urls, track),
		});
	}

	function play(): void {
		const press = pressOutcome(get(), loadedQueueId);
		if (press === 'ignore') return;

		if (press === 'resume') {
			set(resumedState(loading));
			void ensureEngine().play();
			return;
		}

		loadIndex(press.index, true, { resumeAtSeconds: press.resumeAtSeconds });
	}

	return {
		currentTime: () => heldTime(engine, get(), loadedQueueId),
		loadIndex,
		mediaElement: () => engine?.element,

		pause: () => {
			set(pausedState(get().status));
			engine?.pause();
		},

		play,

		seek: (seconds) => {
			ensureEngine().seek(seconds);
		},

		syncVolume() {
			if (engine) syncLevel(engine, get());
		},

		unload() {
			engine?.reset();
			loading = undefined;
			loadedQueueId = undefined;
			set({ currentTimeSeconds: 0, isPaused: true, status: 'idle' });
		},
	};
}

// Every kind happens with a track loaded, so a report without one has nothing to pin it to
function createDiagnostics(api: StoreApi<PlayerStore>, attempt: () => LoadAttempt | undefined) {
	let retriedStage: PlaybackErrorStage | undefined;

	function report(diagnostic: EngineDiagnostic): void {
		const trackId = loadedTrack(api.getState())?.trackId;
		if (trackId === undefined) return;

		api.setState({ diagnostic: { ...diagnostic, isRetry: attempt()?.isRetry ?? false, trackId } });
	}

	return {
		// Read before the attempt chain closes, while the attempt still says it is the re-resolve
		playing: (element: HTMLMediaElement) => {
			if (retriedStage === undefined || attempt()?.isRetry !== true) return;

			report({ ...snapshotMedia(element), kind: 'retry-recovered', stage: retriedStage });
		},
		report,
		retrying: (stage: PlaybackErrorStage) => {
			retriedStage = stage;
		},
	};
}

function endAttempt(
	api: StoreApi<PlayerStore>,
	engine: AudioEngine | undefined,
	state: Partial<PlayerStore>,
): void {
	engine?.reset();
	api.setState(state);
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

function isTypeDeclined(attempt: LoadAttempt | undefined): boolean {
	return attempt?.source.kind === 'picked' && attempt.source.isTypeDeclined;
}

export function isTerminalStatus(status: PlayerStatus): status is TerminalStatus {
	return terminalStatuses.has(status);
}

function isSwitch(loadedQueueId: string | undefined, queueId: string): boolean {
	return loadedQueueId !== undefined && loadedQueueId !== queueId;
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

function resolveStream(urls: PlayerUrls, track: QueuedTrack): Promise<StreamResolution> {
	if (urls.stream) return urls.stream(track);

	return Promise.resolve({ sources: track.sources ?? [], status: 'ok' });
}

function syncLevel(
	engine: AudioEngine,
	{ isMuted, volume }: Pick<PlayerStore, 'isMuted' | 'volume'>,
): void {
	engine.setMuted(isMuted);
	engine.setVolume(volume);
}

// Every report but `onDiagnostic`, `onError` and `onPlaying` is a state write; the retry policy is the caller's
function toEngineCallbacks({
	api,
	diagnostics,
	onError,
	onPlaying,
}: {
	api: StoreApi<PlayerStore>;
	diagnostics: Diagnostics;
	onError: (stage: PlaybackErrorStage) => void;
	onPlaying: () => void;
}): AudioEngineCallbacks {
	const { getState: get, setState: set } = api;

	return {
		isPaused: () => get().isPaused,
		onDiagnostic: diagnostics.report,
		onDuration: (durationSeconds) => {
			set({ durationSeconds });
		},
		onEnded: () => {
			get().next();
		},
		onError,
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
		},
	};
}
