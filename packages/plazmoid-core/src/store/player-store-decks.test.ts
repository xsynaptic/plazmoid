import type { StoreApi } from 'zustand/vanilla';

import { fc, test as propertyTest } from '@fast-check/vitest';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { PlayerStore } from '#store/player-store.ts';
import type { StreamResolution } from '#types.ts';

import { nextInOrder } from '#queue/queue.ts';
import {
	configured,
	fake,
	makeTrack,
	release,
	resetEngine,
	withResolver,
} from '#test/player-store.ts';

beforeEach(resetEngine);

const streamOf = (trackId: string) => `https://api.test/tracks/${trackId}/stream`;

// Playing `from`, with the engine reporting the window open, so the next `timeupdate` prepares
async function playing(store: StoreApi<PlayerStore>, from: string): Promise<void> {
	store.getState().playQueue(release, from);
	await vi.waitFor(() => {
		expect(fake.engine.load).toHaveBeenCalled();
	});
	fake.callbacks.current?.onStatus('playing');
	fake.engine.isNearEnd.mockReturnValue(true);
}

function tick(): void {
	fake.callbacks.current?.onTime(200);
}

async function prepared(store: StoreApi<PlayerStore>, from = 'a'): Promise<void> {
	await playing(store, from);
	tick();
	await vi.waitFor(() => {
		expect(fake.engine.prepare).toHaveBeenLastCalledWith(expect.any(String));
	});
}

describe('preparing the next track', () => {
	test('resolves and preloads the next track once the window opens', async () => {
		const store = configured();

		await prepared(store);

		expect(fake.engine.prepare).toHaveBeenLastCalledWith(streamOf('b'));
		expect(store.getState().preparedQueueId).toBe(store.getState().queue[1]?.queueId);
	});

	test('waits while the window is shut', async () => {
		const store = configured();

		await playing(store, 'a');
		fake.engine.isNearEnd.mockReturnValue(false);
		tick();
		await Promise.resolve();

		expect(fake.engine.prepare).not.toHaveBeenCalled();
		expect(store.getState().preparedQueueId).toBeUndefined();
	});

	test('prepares nothing on the last track', async () => {
		const store = configured();

		await playing(store, 'c');
		tick();
		await Promise.resolve();

		expect(fake.engine.prepare).not.toHaveBeenCalled();
	});

	test('asks the resolver once however many beats pass', async () => {
		const stream = vi.fn((track: { trackId: string }) =>
			Promise.resolve<StreamResolution>({
				sources: [{ url: streamOf(track.trackId) }],
				status: 'ok',
			}),
		);
		const store = withResolver(stream);

		await prepared(store);
		tick();
		tick();

		expect(stream.mock.calls.filter(([track]) => track.trackId === 'b')).toHaveLength(1);
	});
});

describe('what the idle deck may hold', () => {
	test('a change to what plays next empties it at once, and the next beat prepares the new next', async () => {
		const store = configured();

		await prepared(store);
		store.getState().moveTrack(2, 1);

		expect(fake.engine.prepare).toHaveBeenLastCalledWith(undefined);
		expect(store.getState().preparedQueueId).toBeUndefined();

		tick();
		await vi.waitFor(() => {
			expect(fake.engine.prepare).toHaveBeenLastCalledWith(streamOf('c'));
		});
	});

	test('a change that leaves the next track in place keeps the preload', async () => {
		const store = configured();

		await prepared(store);
		fake.engine.prepare.mockClear();
		store.getState().queueTracks([makeTrack('d')]);

		expect(fake.engine.prepare).not.toHaveBeenCalled();
	});

	test('a refresh that changes the next track re-prepares it', async () => {
		const store = configured();

		await prepared(store);
		store.getState().refreshQueue([{ ...makeTrack('b'), title: 'Renamed' }]);

		expect(fake.engine.prepare).toHaveBeenLastCalledWith(undefined);
	});

	test('an unload empties both decks and forgets the preload', async () => {
		const store = configured();

		await prepared(store);
		store.getState().removeAt(0);

		expect(fake.engine.reset).toHaveBeenCalled();
		expect(store.getState().preparedQueueId).toBeUndefined();
	});

	test('an answer that arrives after its preload was dropped loads nothing', async () => {
		const pending = Promise.withResolvers<StreamResolution>();
		const store = withResolver((track) =>
			track.trackId === 'b'
				? pending.promise
				: Promise.resolve({ sources: [{ url: streamOf(track.trackId) }], status: 'ok' }),
		);

		await playing(store, 'a');
		tick();
		store.getState().moveTrack(2, 1);
		pending.resolve({ sources: [{ url: streamOf('b') }], status: 'ok' });
		await Promise.resolve();
		await Promise.resolve();

		expect(fake.engine.prepare).not.toHaveBeenCalledWith(streamOf('b'));
	});
});

describe('one prepare per track', () => {
	test('a preload that fails is not asked for again, and its failure belongs to the next track', async () => {
		const store = configured();

		await prepared(store);
		fake.callbacks.current?.onPrepareError({
			kind: 'media-error',
			message: 'Gone',
			networkState: 3,
			positionSeconds: 0,
			readyState: 0,
		});

		expect(store.getState().diagnostic).toMatchObject({ kind: 'media-error', trackId: 'b' });
		expect(store.getState().status).toBe('playing');
		expect(store.getState().playbackError).toBeUndefined();

		fake.engine.prepare.mockClear();
		tick();
		await Promise.resolve();
		expect(fake.engine.prepare).not.toHaveBeenCalledWith(expect.any(String));
	});

	test('a capped or rejected resolve is held to the crossing', async () => {
		const stream = vi.fn((track: { trackId: string }) =>
			Promise.resolve<StreamResolution>(
				track.trackId === 'b'
					? { status: 'capped' }
					: { sources: [{ url: streamOf(track.trackId) }], status: 'ok' },
			),
		);
		const store = withResolver(stream);

		await playing(store, 'a');
		tick();
		await vi.waitFor(() => {
			expect(store.getState().preparedQueueId).toBeUndefined();
		});
		tick();
		tick();

		expect(stream.mock.calls.filter(([track]) => track.trackId === 'b')).toHaveLength(1);
		expect(store.getState().status).toBe('playing');
	});
});

describe('the crossing', () => {
	test('next starts the prepared deck, written as a load writes it', async () => {
		const store = configured();

		await prepared(store);
		fake.engine.cross.mockReturnValue({ durationSeconds: 241.5, isReady: true });
		fake.engine.load.mockClear();

		const statuses: Array<string> = [];

		store.subscribe((state) => {
			statuses.push(state.status);
		});
		store.getState().next();

		expect(fake.engine.cross).toHaveBeenCalledOnce();
		expect(fake.engine.load).not.toHaveBeenCalled();
		expect(fake.engine.reset).not.toHaveBeenCalled();
		expect(store.getState()).toMatchObject({
			currentIndex: 1,
			currentTimeSeconds: 0,
			durationSeconds: 241.5,
			isPaused: false,
			preparedQueueId: undefined,
			status: 'playing',
		});
		expect(statuses).not.toContain('loading');
	});

	test('the track ending crosses the same way', async () => {
		const store = configured();

		await prepared(store);
		fake.engine.cross.mockReturnValue({ durationSeconds: undefined, isReady: false });
		fake.callbacks.current?.onEnded();

		expect(store.getState()).toMatchObject({
			currentIndex: 1,
			durationSeconds: 180,
			status: 'loading',
		});
	});

	test('a pick of the prepared track crosses too', async () => {
		const store = configured();

		await prepared(store);
		fake.engine.cross.mockReturnValue({ durationSeconds: 200, isReady: true });
		store.getState().playAt(1);

		expect(fake.engine.cross).toHaveBeenCalledOnce();
	});

	test('a deck with nothing to start from loads the track cold', async () => {
		const store = configured();

		await prepared(store);
		fake.engine.load.mockClear();
		store.getState().next();

		expect(fake.engine.reset).toHaveBeenCalled();
		await vi.waitFor(() => {
			expect(fake.engine.load).toHaveBeenCalledWith({ resumeAtSeconds: 0, src: streamOf('b') });
		});
	});

	test('the crossed track prepares its own next once its window opens', async () => {
		const store = configured();

		await prepared(store);
		fake.engine.cross.mockReturnValue({ durationSeconds: 200, isReady: true });
		store.getState().next();
		tick();

		await vi.waitFor(() => {
			expect(fake.engine.prepare).toHaveBeenLastCalledWith(streamOf('c'));
		});
	});

	test('a failure after the crossing re-resolves the crossed track once', async () => {
		const store = configured();

		await prepared(store);
		fake.engine.cross.mockReturnValue({ durationSeconds: 200, isReady: true });
		store.getState().next();
		fake.engine.load.mockClear();
		fake.callbacks.current?.onError('network');

		await vi.waitFor(() => {
			expect(fake.engine.load).toHaveBeenCalledWith(
				expect.objectContaining({ src: streamOf('b') }),
			);
		});
	});
});

const queueSteps = fc.array(
	fc.oneof(
		fc.constant({ kind: 'tick' as const }),
		fc.constant({ kind: 'next' as const }),
		fc.constant({ kind: 'previous' as const }),
		fc.constant({ kind: 'ended' as const }),
		fc.constant({ kind: 'shuffle' as const }),
		fc.constant({ kind: 'rotate' as const }),
		fc.record({ from: fc.nat(5), kind: fc.constant('move' as const), to: fc.nat(5) }),
		fc.record({ at: fc.nat(5), kind: fc.constant('remove' as const) }),
		fc.record({ at: fc.nat(5), kind: fc.constant('pick' as const) }),
		fc.record({
			id: fc.constantFrom('a', 'b', 'c', 'd', 'e'),
			kind: fc.constant('queue' as const),
		}),
		fc.record({
			id: fc.constantFrom('a', 'b', 'c', 'd', 'e'),
			kind: fc.constant('refresh' as const),
			title: fc.constantFrom('One', 'Two'),
		}),
		fc.record({
			canCross: fc.boolean(),
			isReady: fc.boolean(),
			kind: fc.constant('deck' as const),
		}),
	),
	{ maxLength: 20 },
);

type QueueStep = typeof queueSteps extends fc.Arbitrary<Array<infer Step>> ? Step : never;

// The queue's index arithmetic is what the formal model abstracts away, so it is checked here
describe('the idle deck over any queue session', () => {
	propertyTest.prop([queueSteps])(
		'holds only the track next would play, or nothing',
		async (steps) => {
			resetEngine();

			let idle: string | undefined;
			let deck = { canCross: true, isReady: true };

			fake.engine.isNearEnd.mockReturnValue(true);
			fake.engine.prepare.mockImplementation((src) => {
				idle = src;
			});
			fake.engine.reset.mockImplementation(() => {
				idle = undefined;
			});
			fake.engine.cross.mockImplementation(() => {
				if (idle === undefined || !deck.canCross) return;

				idle = undefined;

				return { durationSeconds: 100, isReady: deck.isReady };
			});

			const store = configured();

			store.getState().playQueue(release, 'a');

			for (const step of steps) {
				takeQueueStep(store, step, (next) => {
					deck = next;
				});
				await settle();
				expectIdleOnNext(store.getState(), idle);
			}
		},
	);
});

// Each step's resolves answer, and whatever loaded reports playing, before the deck is read
async function settle(): Promise<void> {
	for (let turn = 0; turn < 4; turn++) await Promise.resolve();
	fake.callbacks.current?.onStatus('playing');
}

function expectIdleOnNext(state: PlayerStore, idle: string | undefined): void {
	const nextIndex =
		state.currentIndex === undefined ? undefined : nextInOrder(state.playOrder, state.currentIndex);
	const next = nextIndex === undefined ? undefined : state.queue[nextIndex];

	if (idle !== undefined) expect(idle).toBe(next && streamOf(next.trackId));
	if (state.preparedQueueId !== undefined) expect(state.preparedQueueId).toBe(next?.queueId);
}

function takeQueueStep(
	store: StoreApi<PlayerStore>,
	step: QueueStep,
	setDeck: (deck: { canCross: boolean; isReady: boolean }) => void,
): void {
	const state = store.getState();
	const length = Math.max(1, state.queue.length);

	switch (step.kind) {
		case 'deck': {
			setDeck({ canCross: step.canCross, isReady: step.isReady });
			return;
		}
		case 'ended': {
			fake.callbacks.current?.onEnded();
			return;
		}
		case 'move': {
			state.moveTrack(step.from % length, step.to % length);
			return;
		}
		case 'next': {
			state.next();
			return;
		}
		case 'pick': {
			state.playAt(step.at % length);
			return;
		}
		case 'previous': {
			state.previous();
			return;
		}
		case 'queue': {
			state.queueTracks([makeTrack(step.id)]);
			return;
		}
		case 'refresh': {
			state.refreshQueue([{ ...makeTrack(step.id), title: step.title }]);
			return;
		}
		case 'remove': {
			state.removeAt(step.at % length);
			return;
		}
		case 'rotate': {
			const ids = state.queue.map((track) => track.queueId);

			state.setQueueOrder([...ids.slice(1), ...ids.slice(0, 1)]);
			return;
		}
		case 'shuffle': {
			state.toggleShuffle();
			return;
		}
		case 'tick': {
			tick();
		}
	}
}

// The clock reads `now` from here on; the track should end 5 s after its last beat at 175 s of 180
function endAt(nowMs: number): void {
	vi.spyOn(Date, 'now').mockReturnValue(nowMs);
}

function crossingReports(store: StoreApi<PlayerStore>) {
	const reports: Array<unknown> = [];

	store.subscribe((state, previous) => {
		if (state.diagnostic?.kind === 'crossing' && state.diagnostic !== previous.diagnostic) {
			reports.push(state.diagnostic);
		}
	});

	return reports;
}

async function ended(store: StoreApi<PlayerStore>, crossed?: { isReady: boolean }) {
	await prepared(store);
	endAt(10_000);
	fake.callbacks.current?.onTime(175);
	if (crossed) fake.engine.cross.mockReturnValue({ durationSeconds: 200, ...crossed });
	endAt(15_000);
	fake.callbacks.current?.onEnded();
}

describe('the crossing diagnostic', () => {
	test('a clean crossing sends nothing', async () => {
		const store = configured();
		const reports = crossingReports(store);

		await ended(store, { isReady: true });
		endAt(15_030);
		fake.callbacks.current?.onStatus('playing');

		expect(reports).toEqual([]);
	});

	test('a crossing onto a ready deck that took over a second to sound reports its gap', async () => {
		const store = configured();
		const reports = crossingReports(store);

		await ended(store, { isReady: true });
		endAt(16_500);
		fake.callbacks.current?.onStatus('playing');

		expect(reports).toEqual([
			expect.objectContaining({ gapMs: 1500, kind: 'crossing', state: 'ready', trackId: 'b' }),
		]);
	});

	test('a crossing onto a deck still buffering reports, pinned to the crossed track', async () => {
		const store = configured();
		const reports = crossingReports(store);

		await ended(store, { isReady: false });
		endAt(15_400);
		fake.callbacks.current?.onStatus('playing');

		expect(reports).toEqual([
			expect.objectContaining({ gapMs: 400, state: 'buffering', trackId: 'b' }),
		]);
	});

	test('an end with nothing to cross onto reports the load as cold', async () => {
		const store = configured();
		const reports = crossingReports(store);

		await ended(store);
		await vi.waitFor(() => {
			expect(fake.engine.load).toHaveBeenLastCalledWith(
				expect.objectContaining({ src: streamOf('b') }),
			);
		});
		endAt(15_900);
		fake.callbacks.current?.onStatus('playing');

		expect(reports).toEqual([expect.objectContaining({ gapMs: 900, state: 'cold' })]);
	});

	test('a refused crossing reports as refused', async () => {
		const store = configured();
		const reports = crossingReports(store);

		await ended(store, { isReady: true });
		fake.callbacks.current?.onRefusedCrossing();
		endAt(15_300);
		fake.callbacks.current?.onStatus('playing');

		expect(reports).toEqual([expect.objectContaining({ state: 'refused' })]);
	});

	test('a pause before the next track sounds, or a press of next, sends nothing', async () => {
		const store = configured();
		const reports = crossingReports(store);

		await ended(store, { isReady: false });
		store.getState().pause();
		fake.callbacks.current?.onStatus('playing');
		store.getState().next();
		fake.callbacks.current?.onStatus('playing');

		expect(reports).toEqual([]);
	});
});
