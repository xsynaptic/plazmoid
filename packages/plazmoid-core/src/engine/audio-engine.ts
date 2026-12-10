import type { Deck, Decks } from '#engine/decks.ts';
import type { EngineDiagnostic, PlaybackErrorStage } from '#types.ts';

import { stallAfterMs } from '#constants.ts';
import {
	createDecks,
	emptyDeck,
	isNearEnd,
	isStarved,
	sourceDeck,
	swapDecks,
} from '#engine/decks.ts';

// Playback is the element's own, which keeps progressive streaming and native seeking
export interface AudioEngine {
	canPlay(type: string): boolean;
	// `undefined` when the idle deck has nothing to start from, so the caller loads the track cold
	cross(): CrossedDeck | undefined;
	currentTime(): number;
	element(): HTMLMediaElement;
	// Close enough to the end, with the rest already buffered, that preloading the next costs this track nothing
	isNearEnd(): boolean;
	load(request: AudioLoadRequest): Promise<void>;
	pause(): void;
	play(): Promise<void>;
	prepare(src: string | undefined): void;
	// The idle deck is the preparation's, which empties it through `prepare(undefined)`
	reset(): void;
	seek(seconds: number): void;
	// iOS makes `volume` read-only and honours `muted` alone
	setMuted(isMuted: boolean): void;
	setVolume(volume: number): void;
}

export interface AudioEngineCallbacks {
	isPaused: () => boolean;
	onDiagnostic?: (diagnostic: EngineDiagnostic) => void;
	onDuration: (durationSeconds: number) => void;
	onEnded: () => void;
	onError: (stage: PlaybackErrorStage) => void;
	onPrepareError: (diagnostic: EngineDiagnostic) => void;
	onRefusedCrossing: () => void;
	onStatus: (status: 'loading' | 'paused' | 'playing') => void;
	onTime: (currentTimeSeconds: number) => void;
}

export type CreateAudioEngine = (callbacks: AudioEngineCallbacks) => AudioEngine;

interface CrossedDeck {
	durationSeconds: number | undefined;
	isReady: boolean;
}

interface AudioLoadRequest {
	// Resumes a restored queue where it left off; the element takes it only once metadata has landed
	resumeAtSeconds: number;
	src: string;
}

interface EngineParts {
	callbacks: AudioEngineCallbacks;
	decks: Decks;
	watchdog: StallWatchdog;
}

type StallWatchdog = ReturnType<typeof createStallWatchdog>;

// `readyState` values, which happy-dom does not name
const readyStates = { futureData: 3, nothing: 0 } as const;

export function createAudioEngine(callbacks: AudioEngineCallbacks): AudioEngine {
	const decks = createDecks();
	const watchdog = createStallWatchdog(
		() => decks.active.audio,
		(diagnostic) => callbacks.onDiagnostic?.(diagnostic),
	);
	const parts = { callbacks, decks, watchdog };
	const playback = createPlayback(parts);

	// Built inside the first press: Safari and Android WebView grant playback per element, and `load()` in a gesture lifts that for good
	decks.idle.audio.load();

	for (const deck of decks.both) listenToDeck(deck, parts);

	// A load started while hidden can sit with nothing for good; a pause and a play fixed it by hand, so each return tries once
	document.addEventListener('visibilitychange', () => {
		if (document.hidden || callbacks.isPaused() || !isStarved(decks.active)) return;

		decks.active.sourcedAtMs = performance.now();
		decks.active.audio.load();
		void playback.play();
	});

	return {
		canPlay: (type) => decks.active.audio.canPlayType(type) !== '',
		cross: () => {
			const incoming = decks.idle;
			const { readyState } = incoming.audio;

			if (readyState === readyStates.nothing || !incoming.audio.hasAttribute('src')) return;

			const outgoing = decks.active;
			const isReady = readyState >= readyStates.futureData;

			swapDecks(decks);
			decks.pendingResumeAtSeconds = undefined;
			// Pausing and emptying it also drops whatever it still had queued
			emptyDeck(outgoing);
			watchdog.restart();

			if (!isReady) watchdog.arm();
			void playback.playCrossed(incoming);

			const { duration } = incoming.audio;

			return { durationSeconds: Number.isFinite(duration) ? duration : undefined, isReady };
		},
		currentTime: () => decks.active.audio.currentTime,
		element: () => decks.active.audio,
		isNearEnd: () => isNearEnd(decks.active.audio),
		async load({ resumeAtSeconds, src }) {
			decks.pendingResumeAtSeconds = resumeAtSeconds > 0 ? resumeAtSeconds : undefined;
			await playback.source(src);
		},
		pause: () => {
			decks.active.audio.pause();
		},
		play: playback.play,
		prepare: (src) => {
			if (src === undefined) {
				emptyDeck(decks.idle);
				return;
			}

			sourceDeck(decks.idle, src);
		},
		reset: () => {
			decks.pendingResumeAtSeconds = undefined;
			watchdog.clear();
			emptyDeck(decks.active);
		},
		// A seek during the load wins over the offset the load was given
		seek: (seconds) => {
			decks.pendingResumeAtSeconds = undefined;
			decks.active.audio.currentTime = seconds;
		},
		setMuted: (isMuted) => {
			for (const deck of decks.both) deck.audio.muted = isMuted;
		},
		setVolume: (volume) => {
			for (const deck of decks.both) deck.audio.volume = volume;
		},
	};
}

export function snapshotMedia(element: HTMLMediaElement) {
	return {
		networkState: element.networkState,
		positionSeconds: element.currentTime,
		readyState: element.readyState,
	};
}

// Safari before 16.4 has no `userActivation`, which is reported as absent rather than as spent
function activationState() {
	return 'userActivation' in navigator
		? { isActivationLive: navigator.userActivation.isActive }
		: {};
}

function bufferedAhead(element: HTMLMediaElement): number {
	const { buffered, currentTime } = element;

	for (let index = 0; index < buffered.length; index++) {
		if (buffered.start(index) <= currentTime && currentTime <= buffered.end(index)) {
			return buffered.end(index) - currentTime;
		}
	}

	return 0;
}

function createPlayback({ callbacks, decks, watchdog }: EngineParts) {
	function onPlayRefused(error: unknown): void {
		if (isDomException(error, 'AbortError')) return;

		// A refused element never fires `pause`, so nothing else would stand the watchdog down
		watchdog.clear();

		// A failed source already sent `media-error`; `play-rejected` stays for refusals
		if (isDomException(error, 'NotSupportedError')) return;

		callbacks.onDiagnostic?.(playRejectedDiagnostic(decks.active.audio, error));

		// Only an autoplay refusal is the promise's to report; a media failure already came through the error event, and AbortError is a superseding load
		if (!isDomException(error, 'NotAllowedError')) return;

		callbacks.onStatus('paused');
	}

	async function play(): Promise<void> {
		const deck = decks.active;

		try {
			await deck.audio.play();
		} catch (error) {
			if (deck === decks.active) onPlayRefused(error);
		}
	}

	async function source(src: string): Promise<void> {
		watchdog.restart();
		sourceDeck(decks.active, src);

		// Loading throws away the element's queued events, a pending `pause` included, so report the pause here
		if (callbacks.isPaused()) {
			callbacks.onStatus('paused');
			return;
		}

		callbacks.onStatus('loading');
		watchdog.arm();
		await play();
	}

	// A refused crossing goes back to the deck that just played, which holds the grant; measured locked on an iPhone
	async function playCrossed(incoming: Deck): Promise<void> {
		try {
			await incoming.audio.play();
		} catch (error) {
			const src = incoming.audio.getAttribute('src');

			if (src === null || incoming !== decks.active) return;
			if (!isDomException(error, 'NotAllowedError')) {
				onPlayRefused(error);
				return;
			}

			callbacks.onDiagnostic?.(playRejectedDiagnostic(incoming.audio, error));
			callbacks.onRefusedCrossing();
			swapDecks(decks);
			emptyDeck(incoming);
			await source(src);
		}
	}

	return { play, playCrossed, source };
}

// Reports once per load and never touches status
function createStallWatchdog(
	element: () => HTMLMediaElement,
	onStall: (diagnostic: EngineDiagnostic) => void,
) {
	let hasPlayed = false;
	let hasReported = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function clear(): void {
		clearTimeout(timer);
		timer = undefined;
	}

	return {
		arm: () => {
			if (timer !== undefined || hasReported) return;

			timer = setTimeout(() => {
				timer = undefined;
				hasReported = true;
				onStall({
					...snapshotMedia(element()),
					bufferedAheadSeconds: bufferedAhead(element()),
					hasPlayed,
					kind: 'stall',
				});
			}, stallAfterMs);
		},
		clear,
		played: () => {
			hasPlayed = true;
			clear();
		},
		restart: () => {
			hasPlayed = false;
			hasReported = false;
			clear();
		},
	};
}

// Chrome answers MEDIA_ERR_SRC_NOT_SUPPORTED for a missing object as well as an unplayable codec
function errorStage(error: MediaError | null): PlaybackErrorStage {
	switch (error?.code) {
		case MediaError.MEDIA_ERR_DECODE: {
			return 'decode';
		}
		case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED: {
			return 'unsupported';
		}
		default: {
			return 'network';
		}
	}
}

function isDomException(error: unknown, name: string) {
	return error instanceof DOMException && error.name === name;
}

// Routed by role at dispatch: the idle deck only ever reports a failure, which belongs to the preload
function listenToDeck(deck: Deck, { callbacks, decks, watchdog }: EngineParts): void {
	const { audio } = deck;

	function onActive(type: string, listener: () => void): void {
		audio.addEventListener(type, () => {
			if (deck === decks.active) listener();
		});
	}

	onActive('timeupdate', () => {
		// Loading zeroes the clock, which is not where a resuming load is headed
		if (decks.pendingResumeAtSeconds !== undefined) return;

		callbacks.onTime(audio.currentTime);
	});
	onActive('loadedmetadata', () => {
		// A stream served without a length keeps the queue's duration, which the lock screen needs for its controls
		if (Number.isFinite(audio.duration)) callbacks.onDuration(audio.duration);

		if (decks.pendingResumeAtSeconds === undefined) return;

		audio.currentTime = decks.pendingResumeAtSeconds;
		decks.pendingResumeAtSeconds = undefined;
	});
	onActive('ended', callbacks.onEnded);
	onActive('waiting', () => {
		watchdog.arm();
		callbacks.onStatus('loading');
	});
	onActive('playing', () => {
		watchdog.played();
		callbacks.onStatus('playing');
	});
	onActive('pause', () => {
		watchdog.clear();

		// The natural end fires `pause` then `ended` in one task; `ended` decides what follows, so the bar never flickers to paused
		if (!audio.ended) callbacks.onStatus('paused');
	});
	audio.addEventListener('error', () => {
		const diagnostic = mediaErrorDiagnostic(audio);

		if (deck !== decks.active) {
			emptyDeck(deck);
			callbacks.onPrepareError(diagnostic);
			return;
		}

		watchdog.clear();

		// Before `onError`, so the store holds the browser's own words by the time the status turns
		callbacks.onDiagnostic?.(diagnostic);
		callbacks.onError(errorStage(audio.error));
	});
}

function mediaErrorDiagnostic(element: HTMLMediaElement): EngineDiagnostic {
	const { error } = element;

	return {
		...snapshotMedia(element),
		...(error ? { code: error.code } : {}),
		kind: 'media-error',
		message: error?.message ?? '',
	};
}

function playRejectedDiagnostic(element: HTMLMediaElement, error: unknown): EngineDiagnostic {
	return {
		...snapshotMedia(element),
		...activationState(),
		kind: 'play-rejected',
		message: error instanceof Error ? error.message : String(error),
		name: error instanceof Error ? error.name : 'unknown',
	};
}
