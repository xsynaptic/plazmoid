import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { AudioEngine, AudioEngineCallbacks } from '#engine/audio-engine.ts';

import { stallAfterMs } from '#constants.ts';
import { createAudioEngine } from '#engine/audio-engine.ts';

const current = { resumeAtSeconds: 0, src: 'https://api.test/a' };
const nextSrc = 'https://api.test/b';

let isPaused = false;
let media: ReturnType<typeof spyOnMedia>;

function createCallbacks() {
	return {
		isPaused: () => isPaused,
		onDiagnostic: vi.fn(),
		onDuration: vi.fn(),
		onEnded: vi.fn(),
		onError: vi.fn(),
		onPrepareError: vi.fn(),
		onRefusedCrossing: vi.fn(),
		onStatus: vi.fn(),
		onTime: vi.fn(),
	} satisfies AudioEngineCallbacks;
}

function spyOnMedia() {
	return {
		load: vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(vi.fn()),
		pause: vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(vi.fn()),
		play: vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(),
	};
}

// The engine never hands out its idle deck, so the test finds it by the source it was given
function idleDeck(): HTMLMediaElement {
	const deck = (media.load.mock.contexts as Array<HTMLMediaElement>).findLast(
		(element) => element.getAttribute('src') === nextSrc,
	);
	if (!deck) throw new Error('Nothing was prepared');

	return deck;
}

function setReadyState(element: HTMLMediaElement, readyState: number): void {
	vi.spyOn(element, 'readyState', 'get').mockReturnValue(readyState);
}

async function preparedEngine(callbacks: AudioEngineCallbacks, readyState = 4) {
	const engine = createAudioEngine(callbacks);

	await engine.load(current);
	engine.prepare(nextSrc);

	const idle = idleDeck();

	setReadyState(idle, readyState);

	return { engine, idle, outgoing: engine.element() };
}

function showPageAfter(elapsedMs: number): void {
	const now = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + elapsedMs);

	document.dispatchEvent(new Event('visibilitychange'));
	now.mockRestore();
}

function setBuffered(element: HTMLMediaElement, ranges: Array<[number, number]>): void {
	vi.spyOn(element, 'buffered', 'get').mockReturnValue({
		end: (index: number) => ranges[index]?.[1] ?? 0,
		length: ranges.length,
		start: (index: number) => ranges[index]?.[0] ?? 0,
	});
}

function setClock(element: HTMLMediaElement, currentTime: number, duration: number): void {
	vi.spyOn(element, 'currentTime', 'get').mockReturnValue(currentTime);
	vi.spyOn(element, 'duration', 'get').mockReturnValue(duration);
}

function crossed(engine: AudioEngine) {
	const deck = engine.cross();
	if (!deck) throw new Error('The engine declined to cross');

	return deck;
}

beforeEach(() => {
	isPaused = false;
	media = spyOnMedia();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('two decks', () => {
	// Safari and Android WebView grant playback per element, and the engine is built inside the first press
	test('the idle deck is loaded once as the engine is built, so a gesture has touched both', () => {
		const engine = createAudioEngine(createCallbacks());
		const [unlocked] = media.load.mock.contexts as Array<HTMLMediaElement>;

		expect(unlocked).toBeDefined();
		expect(unlocked).not.toBe(engine.element());
		expect(unlocked?.hasAttribute('src')).toBe(false);
	});

	test('a crossing hands the active role to the prepared deck and plays it', async () => {
		const { engine, idle } = await preparedEngine(createCallbacks());

		media.play.mockClear();
		crossed(engine);

		expect(engine.element()).toBe(idle);
		expect(media.play.mock.contexts).toEqual([idle]);
	});

	test('a crossing mid-track pauses the old deck and drops its source', async () => {
		const { engine, outgoing } = await preparedEngine(createCallbacks());

		media.pause.mockClear();
		crossed(engine);

		expect(media.pause.mock.contexts).toContain(outgoing);
		expect(outgoing.hasAttribute('src')).toBe(false);
	});

	test('the deck has nothing to start from before it holds metadata, or without a source', async () => {
		const { engine } = await preparedEngine(createCallbacks(), 0);

		expect(engine.cross()).toBeUndefined();

		engine.prepare(undefined);
		expect(engine.cross()).toBeUndefined();
	});

	test('a crossing reports the deck duration, and readiness from what it has buffered', async () => {
		const { engine, idle } = await preparedEngine(createCallbacks(), 2);

		vi.spyOn(idle, 'duration', 'get').mockReturnValue(245.5);

		expect(crossed(engine)).toEqual({ durationSeconds: 245.5, isReady: false });
	});

	test('a stream served without a length crosses with no duration over the queue one', async () => {
		const { engine, idle } = await preparedEngine(createCallbacks());

		vi.spyOn(idle, 'duration', 'get').mockReturnValue(Infinity);

		expect(crossed(engine)).toEqual({ durationSeconds: undefined, isReady: true });
	});

	test('the idle deck failing goes to the preload, empties it, and never to the playing track', async () => {
		const callbacks = createCallbacks();
		const { idle } = await preparedEngine(callbacks);

		idle.dispatchEvent(new Event('error'));

		expect(callbacks.onPrepareError).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'media-error' }),
		);
		expect(callbacks.onError).not.toHaveBeenCalled();
		expect(idle.hasAttribute('src')).toBe(false);
	});

	// Its task was queued before the crossing, so the error now belongs to the shown track, which re-resolves as a load's error does
	test('an idle error that arrives after the crossing reaches the playing track', async () => {
		const callbacks = createCallbacks();
		const { engine, idle } = await preparedEngine(callbacks);

		vi.stubGlobal('MediaError', { MEDIA_ERR_DECODE: 3, MEDIA_ERR_SRC_NOT_SUPPORTED: 4 });
		crossed(engine);
		idle.dispatchEvent(new Event('error'));

		expect(callbacks.onError).toHaveBeenCalledOnce();
		expect(callbacks.onPrepareError).not.toHaveBeenCalled();
	});

	test('the idle deck reports nothing else, and the old deck nothing once crossed', async () => {
		const callbacks = createCallbacks();
		const { engine, idle, outgoing } = await preparedEngine(callbacks);

		callbacks.onStatus.mockClear();

		for (const type of ['timeupdate', 'loadedmetadata', 'playing', 'waiting', 'pause', 'ended']) {
			idle.dispatchEvent(new Event(type));
		}

		crossed(engine);

		for (const type of ['timeupdate', 'loadedmetadata', 'playing', 'waiting', 'pause', 'ended']) {
			outgoing.dispatchEvent(new Event(type));
		}

		expect(callbacks.onStatus).not.toHaveBeenCalled();
		expect(callbacks.onTime).not.toHaveBeenCalled();
		expect(callbacks.onEnded).not.toHaveBeenCalled();
		expect(callbacks.onDuration).not.toHaveBeenCalled();
	});

	test('the pause that comes with the natural end is not reported; `ended` decides', async () => {
		const callbacks = createCallbacks();
		const engine = createAudioEngine(callbacks);

		await engine.load(current);
		callbacks.onStatus.mockClear();

		const element = engine.element();
		const ended = vi.spyOn(element, 'ended', 'get').mockReturnValue(true);

		element.dispatchEvent(new Event('pause'));
		element.dispatchEvent(new Event('ended'));
		expect(callbacks.onStatus).not.toHaveBeenCalled();
		expect(callbacks.onEnded).toHaveBeenCalledOnce();

		ended.mockReturnValue(false);
		element.dispatchEvent(new Event('pause'));
		expect(callbacks.onStatus).toHaveBeenCalledWith('paused');
	});

	test('volume and mute reach both decks', async () => {
		const { engine, idle, outgoing } = await preparedEngine(createCallbacks());

		engine.setVolume(0.3);
		engine.setMuted(true);

		for (const deck of [idle, outgoing]) {
			expect(deck.volume).toBe(0.3);
			expect(deck.muted).toBe(true);
		}
	});

	describe('the refusal fallback', () => {
		test('a refused crossing loads the same stream into the deck that just played', async () => {
			const callbacks = createCallbacks();
			const { engine, idle, outgoing } = await preparedEngine(callbacks);

			media.play.mockImplementation(function (this: HTMLMediaElement) {
				return this === idle
					? Promise.reject(new DOMException('Refused', 'NotAllowedError'))
					: Promise.resolve();
			});
			crossed(engine);

			await vi.waitFor(() => {
				expect(engine.element()).toBe(outgoing);
			});
			expect(outgoing.getAttribute('src')).toBe(nextSrc);
			expect(idle.hasAttribute('src')).toBe(false);
			expect(media.play.mock.contexts.at(-1)).toBe(outgoing);
			expect(callbacks.onStatus).toHaveBeenLastCalledWith('loading');
			expect(callbacks.onDiagnostic).toHaveBeenCalledWith(
				expect.objectContaining({ kind: 'play-rejected', name: 'NotAllowedError' }),
			);
		});

		test('a crossing superseded before its play settles is left alone', async () => {
			const { engine, idle, outgoing } = await preparedEngine(createCallbacks());
			const pendingPlay = Promise.withResolvers<undefined>();

			media.play.mockImplementation(function (this: HTMLMediaElement) {
				return this === idle ? pendingPlay.promise : Promise.resolve();
			});
			crossed(engine);
			engine.reset();
			pendingPlay.reject(new DOMException('Refused', 'NotAllowedError'));
			await Promise.resolve();

			expect(outgoing.hasAttribute('src')).toBe(false);
		});
	});

	describe('the window for preparing', () => {
		test('opens within 30 s of the end once the rest is buffered', async () => {
			const engine = createAudioEngine(createCallbacks());

			await engine.load(current);

			const element = engine.element();

			setClock(element, 200, 225);
			setBuffered(element, [[0, 224.6]]);
			expect(engine.isNearEnd()).toBe(true);
		});

		test('stays shut while the rest of the track is still arriving', async () => {
			const engine = createAudioEngine(createCallbacks());

			await engine.load(current);

			const element = engine.element();

			setClock(element, 200, 225);
			setBuffered(element, [[0, 210]]);
			expect(engine.isNearEnd()).toBe(false);
		});

		test('stays shut further from the end, and for a stream without a length', async () => {
			const engine = createAudioEngine(createCallbacks());

			await engine.load(current);

			const element = engine.element();

			setClock(element, 100, 225);
			setBuffered(element, [[0, 225]]);
			expect(engine.isNearEnd()).toBe(false);

			setClock(element, 100, Infinity);
			expect(engine.isNearEnd()).toBe(false);
		});

		// A seek into the window lands in a range of its own
		test('reads the buffered range the playhead is in', async () => {
			const engine = createAudioEngine(createCallbacks());

			await engine.load(current);

			const element = engine.element();

			setClock(element, 210, 225);
			setBuffered(element, [
				[0, 100],
				[205, 215],
			]);
			expect(engine.isNearEnd()).toBe(false);
		});
	});

	describe('the stall watchdog and recovery follow the active deck', () => {
		beforeEach(() => {
			vi.useFakeTimers();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		test('a crossing onto a deck still buffering arms the watchdog on that deck', async () => {
			const callbacks = createCallbacks();
			const { engine, outgoing } = await preparedEngine(callbacks, 1);

			outgoing.dispatchEvent(new Event('playing'));
			crossed(engine);
			vi.advanceTimersByTime(stallAfterMs);

			expect(callbacks.onDiagnostic).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ hasPlayed: false, kind: 'stall', readyState: 1 }),
			);
		});

		test('a crossing onto a ready deck arms nothing', async () => {
			const callbacks = createCallbacks();
			const { engine, outgoing } = await preparedEngine(callbacks);

			outgoing.dispatchEvent(new Event('playing'));
			crossed(engine);
			vi.advanceTimersByTime(stallAfterMs * 2);

			expect(callbacks.onDiagnostic).not.toHaveBeenCalled();
		});

		test('a starved deck that took the active role is sourced again on return', async () => {
			const callbacks = createCallbacks();
			const { engine, idle } = await preparedEngine(callbacks, 1);

			crossed(engine);
			setReadyState(idle, 0);
			media.load.mockClear();
			showPageAfter(stallAfterMs);

			// Engines from earlier tests still listen on the document, so only this deck's loads count
			expect(media.load.mock.contexts.filter((context) => context === idle)).toHaveLength(1);
		});
	});
});
