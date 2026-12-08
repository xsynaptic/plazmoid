import { stallAfterMs } from '#constants.ts';

export interface Deck {
	audio: HTMLAudioElement;
	sourcedAtMs: number | undefined;
}

// The active deck holds the shown track; the idle one holds nothing or the next track and never plays
export interface Decks {
	active: Deck;
	readonly both: readonly [Deck, Deck];
	idle: Deck;
	// Resumes the active deck's load once metadata lands, since loading zeroes the clock
	pendingResumeAtSeconds: number | undefined;
}

// The last 30 s of a 160 kbit/s stream are normally buffered long before; every engine had the next track whole by the end
const prepareLeadSeconds = 30;

// Opus streams can report a buffered end a fraction short of the duration
const bufferedEndToleranceSeconds = 1;

export function createDecks(): Decks {
	const both = [createDeck(), createDeck()] as const;

	return { active: both[0], both, idle: both[1], pendingResumeAtSeconds: undefined };
}

// Dropping the source stops the track downloading against the next; an empty `src` would raise an error event instead
// `load()` also drops the `pause` just queued, even on a deck with no source that was asked to play
export function emptyDeck(deck: Deck): void {
	deck.sourcedAtMs = undefined;
	deck.audio.pause();
	deck.audio.removeAttribute('src');
	deck.audio.load();
}

export function isNearEnd(element: HTMLMediaElement): boolean {
	const { buffered, currentTime, duration } = element;

	if (!Number.isFinite(duration) || duration - currentTime > prepareLeadSeconds) return false;

	for (let index = 0; index < buffered.length; index++) {
		if (buffered.start(index) > currentTime || buffered.end(index) < currentTime) continue;

		return buffered.end(index) >= duration - bufferedEndToleranceSeconds;
	}

	return false;
}

// On the stall report's threshold, so the diagnostic is out before a recovery hides it
export function isStarved({ audio, sourcedAtMs }: Deck): boolean {
	if (sourcedAtMs === undefined || audio.readyState > 0) return false;

	return performance.now() - sourcedAtMs >= stallAfterMs;
}

export function sourceDeck(deck: Deck, src: string): void {
	deck.audio.src = src;
	deck.audio.load();
	deck.sourcedAtMs = performance.now();
}

export function swapDecks(decks: Decks): void {
	const { active, idle } = decks;

	decks.active = idle;
	decks.idle = active;
}

function createDeck(): Deck {
	const audio = new Audio();

	// Matches the preconnect's `crossorigin`, so the stream reuses that connection
	audio.crossOrigin = 'anonymous';
	audio.preload = 'auto';

	return { audio, sourcedAtMs: undefined };
}
