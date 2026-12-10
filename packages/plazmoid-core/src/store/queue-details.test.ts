import type { StoreApi } from 'zustand/vanilla';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { PlayerStore } from '#store/player-store.ts';
import type { PlayerUrls, Track, TrackDetail } from '#types.ts';

import { queueDetailStorageKey } from '#constants.ts';
import { createMockEngine } from '#engine/audio-engine-mock.ts';
import { createMemoryStorage } from '#lib/storage.ts';
import { createWritablePlayerStore } from '#store/player-store.ts';
import { isDetailPending } from '#store/selectors.ts';
import { testStorage } from '#test/player-store.ts';

const waveform = {
	formatVersion: 2,
	mode: 'overall',
	overview: 'M8w=',
	pairCount: 2,
	rmsRange: [204, 207],
	sampleRate: 44_100,
} as const satisfies TrackDetail['waveform'];

const strip: TrackDetail = { waveform };

function makeTrack(trackId: string): Track {
	return { artistLine: 'Nebula Drift', releaseTitle: 'Cosmic Drift', title: trackId, trackId };
}

function createStore(
	detail: PlayerUrls['detail'],
	{ isPersistent = false } = {},
): StoreApi<PlayerStore> {
	const store = createWritablePlayerStore({
		createEngine: createMockEngine().createEngine,
		storage: isPersistent ? testStorage : createMemoryStorage(),
	});

	store.getState().configure({
		urls: {
			detail,
			stream: ({ trackId }) =>
				Promise.resolve({ sources: [{ url: `https://api.test/${trackId}` }], status: 'ok' }),
		},
	});

	return store;
}

async function settle(): Promise<void> {
	await vi.advanceTimersByTimeAsync(0);
}

function offline(): Promise<never> {
	return Promise.reject(new Error('offline'));
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });
});

afterEach(() => {
	vi.useRealTimers();
	localStorage.clear();
});

describe('queued detail', () => {
	test('is awaited from the press until the host answers, then held by track id', async () => {
		const answer = Promise.withResolvers<TrackDetail>();
		const store = createStore(() => answer.promise);

		expect(isDetailPending(store.getState())).toBe(false);

		store.getState().playQueue([makeTrack('a')], 'a');
		await settle();

		expect(isDetailPending(store.getState())).toBe(true);

		answer.resolve(strip);
		await settle();

		expect(isDetailPending(store.getState())).toBe(false);
		expect(store.getState().details.get('a')).toBe(strip);
	});

	test.each([
		['rejects', offline],
		['has nothing', () => Promise.resolve(undefined)],
	])('stops waiting when the host %s', async (_outcome, detail) => {
		const store = createStore(detail);

		store.getState().playQueue([makeTrack('a')], 'a');
		await settle();

		expect(isDetailPending(store.getState())).toBe(false);
		expect(store.getState().details.get('a')).toStrictEqual({});
	});

	test('never waits on a host that resolves no detail', () => {
		const store = createStore(undefined);

		store.getState().playQueue([makeTrack('a')], 'a');

		expect(isDetailPending(store.getState())).toBe(false);
	});

	test('leaves with its track, and is asked for again when the track is queued again', async () => {
		const detail = vi.fn(() => Promise.resolve(strip));
		const store = createStore(detail);

		store.getState().playQueue([makeTrack('a'), makeTrack('b')], 'a');
		await settle();
		store.getState().moveTrack(0, 1);

		expect(detail).toHaveBeenCalledTimes(2);

		store.getState().removeAt(0);

		expect([...store.getState().details.keys()]).toStrictEqual(['a']);

		store.getState().queueTracks([makeTrack('b')]);
		await settle();

		expect(detail).toHaveBeenCalledTimes(3);
		expect(store.getState().details.get('b')).toBe(strip);
	});
});

function reconfigure(store: StoreApi<PlayerStore>, detail: PlayerUrls['detail']): void {
	store.getState().configure({
		urls: { ...store.getState().urls, detail },
	});
}

describe('replaced resolver', () => {
	test('an answer from the resolver that was replaced lands nothing', async () => {
		const replaced = Promise.withResolvers<TrackDetail>();
		const fresh: TrackDetail = { trackCount: 2 };
		const store = createStore(() => replaced.promise);

		store.getState().loadQueue([makeTrack('a')]);
		reconfigure(store, () => Promise.resolve(fresh));
		await settle();
		replaced.resolve({ trackCount: 1 });
		await settle();

		expect(store.getState().details.get('a')).toBe(fresh);
	});

	test('a failure from the resolver that was replaced asks the current one nothing more', async () => {
		const replaced = Promise.withResolvers<TrackDetail>();
		const current = vi.fn(() => Promise.withResolvers<TrackDetail>().promise);
		const store = createStore(() => replaced.promise);

		store.getState().loadQueue([makeTrack('a')]);
		reconfigure(store, current);
		replaced.reject(new Error('offline'));
		await vi.advanceTimersByTimeAsync(60_000);

		expect(current).toHaveBeenCalledOnce();
	});

	test('a track queued again while its request is out waits on that answer', async () => {
		const answer = Promise.withResolvers<TrackDetail>();
		const detail = vi.fn(() => answer.promise);
		const store = createStore(detail);

		store.getState().loadQueue([makeTrack('a')]);
		store.getState().clearQueue();
		store.getState().queueTracks([makeTrack('a')]);
		answer.resolve(strip);
		await settle();

		expect(detail).toHaveBeenCalledOnce();
		expect(store.getState().details.get('a')).toBe(strip);
	});
});

describe('detail window', () => {
	test('a restored queue spanning several releases asks for the displayed and next tracks only, then each as it enters', async () => {
		const queue = ['one', 'two', 'three'].flatMap((release) =>
			['a', 'b'].map((side) => ({ ...makeTrack(`${release}-${side}`), releaseTitle: release })),
		);
		const first = createStore(() => Promise.resolve(strip), { isPersistent: true });

		first.getState().playQueue(queue, 'two-a');
		await settle();

		const detail = vi.fn<NonNullable<PlayerUrls['detail']>>(() => Promise.resolve(strip));
		const second = createStore(detail, { isPersistent: true });

		await settle();

		expect(detail.mock.calls.map(([{ trackId }]) => trackId)).toStrictEqual(['two-a', 'two-b']);

		second.getState().next();
		await settle();

		expect(detail.mock.calls.map(([{ trackId }]) => trackId)).toStrictEqual([
			'two-a',
			'two-b',
			'three-a',
		]);
	});

	test('a queue loaded with nothing playing asks for its first track and the one after', async () => {
		const detail = vi.fn<NonNullable<PlayerUrls['detail']>>(() => Promise.resolve(strip));
		const store = createStore(detail);

		store.getState().loadQueue([makeTrack('a'), makeTrack('b'), makeTrack('c')]);
		await settle();

		expect(detail.mock.calls.map(([{ trackId }]) => trackId)).toStrictEqual(['a', 'b']);
	});
});

describe('detail retry', () => {
	test('asks again after the base delay, and the answer replaces the groove', async () => {
		const detail = vi
			.fn<NonNullable<PlayerUrls['detail']>>()
			.mockImplementationOnce(offline)
			.mockResolvedValue(strip);
		const store = createStore(detail);

		store.getState().playQueue([makeTrack('a')], 'a');
		await settle();

		expect(store.getState().details.get('a')).toStrictEqual({});

		await vi.advanceTimersByTimeAsync(1999);

		expect(detail).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(1);

		expect(detail).toHaveBeenCalledTimes(2);
		expect(store.getState().details.get('a')).toBe(strip);
	});

	test('doubles the delay up to the cap, and starts over after a success', async () => {
		let isOnline = false;
		const detail = vi.fn(() => (isOnline ? Promise.resolve(strip) : offline()));
		const store = createStore(detail);

		store.getState().playQueue([makeTrack('a')], 'a');
		await settle();

		for (const delayMs of [2000, 4000, 8000, 16_000, 30_000, 30_000]) {
			const asked = detail.mock.calls.length;

			await vi.advanceTimersByTimeAsync(delayMs - 1);

			expect(detail).toHaveBeenCalledTimes(asked);

			await vi.advanceTimersByTimeAsync(1);

			expect(detail).toHaveBeenCalledTimes(asked + 1);
		}

		isOnline = true;
		await vi.advanceTimersByTimeAsync(30_000);

		expect(store.getState().details.get('a')).toBe(strip);

		isOnline = false;
		store.getState().queueTracks([makeTrack('b')]);
		await settle();

		const asked = detail.mock.calls.length;

		await vi.advanceTimersByTimeAsync(2000);

		expect(detail).toHaveBeenCalledTimes(asked + 1);
	});

	test('waits out one delay for every track the host failed, and asks for them together', async () => {
		const detail = vi.fn<NonNullable<PlayerUrls['detail']>>(offline);
		const store = createStore(detail);

		store.getState().playQueue([makeTrack('a'), makeTrack('b')], 'a');
		await settle();
		await vi.advanceTimersByTimeAsync(2000);
		await vi.advanceTimersByTimeAsync(3999);

		expect(detail.mock.calls.map(([{ trackId }]) => trackId)).toStrictEqual(['a', 'b', 'a', 'b']);
	});

	test('does not ask again for a track the host has nothing for', async () => {
		const detail = vi.fn(() => Promise.resolve(undefined));
		const store = createStore(detail);

		store.getState().playQueue([makeTrack('a')], 'a');
		await vi.advanceTimersByTimeAsync(60_000);

		expect(detail).toHaveBeenCalledOnce();
	});

	test('does not ask for a track that left the Queue while its retry was waiting', async () => {
		const detail = vi.fn<NonNullable<PlayerUrls['detail']>>(offline);
		const store = createStore(detail);

		store.getState().playQueue([makeTrack('a'), makeTrack('b')], 'a');
		await settle();
		store.getState().removeAt(1);
		await vi.advanceTimersByTimeAsync(2000);

		expect(detail.mock.calls.map(([{ trackId }]) => trackId)).toStrictEqual(['a', 'b', 'a']);

		store.getState().clearQueue();

		expect(vi.getTimerCount()).toBe(0);
	});
});

describe('detail persistence', () => {
	test.each([
		['fails', offline],
		['has nothing', () => Promise.resolve(undefined)],
	])('never stores the empty detail of a track the host %s for', async (_outcome, detail) => {
		const store = createStore(
			(track) => (track.trackId === 'a' ? Promise.resolve(strip) : detail()),
			{
				isPersistent: true,
			},
		);

		store.getState().loadQueue([makeTrack('a'), makeTrack('b')]);
		await settle();

		expect(JSON.parse(testStorage.getItem(queueDetailStorageKey) ?? '{}')).toStrictEqual({
			a: strip,
		});

		store.getState().removeAt(0);

		expect(store.getState().details.get('b')).toStrictEqual({});
		expect(testStorage.getItem(queueDetailStorageKey)).toBeNull();
	});

	test('holds the displayed track alone, following it through an advance', async () => {
		const store = createStore(({ trackId }) => Promise.resolve({ trackCount: trackId.length }), {
			isPersistent: true,
		});

		store.getState().playQueue([makeTrack('a'), makeTrack('bb')], 'a');
		await settle();

		expect(JSON.parse(testStorage.getItem(queueDetailStorageKey) ?? '{}')).toStrictEqual({
			a: { trackCount: 1 },
		});

		store.getState().next();

		expect(JSON.parse(testStorage.getItem(queueDetailStorageKey) ?? '{}')).toStrictEqual({
			bb: { trackCount: 2 },
		});
	});

	test('restores the displayed detail out of a map that holds every queued track', async () => {
		const first = createStore(() => Promise.resolve(strip), { isPersistent: true });

		first.getState().loadQueue([makeTrack('a'), makeTrack('b')]);
		await settle();
		testStorage.setItem(queueDetailStorageKey, JSON.stringify({ a: strip, b: { trackCount: 9 } }));

		const second = createStore(offline, { isPersistent: true });

		expect(isDetailPending(second.getState())).toBe(false);
		expect(second.getState().details.get('a')).toStrictEqual(strip);
		expect(second.getState().details.get('b')).toStrictEqual({ trackCount: 9 });
	});

	test("restores a detail stored by version 1 without that version's waveform fields, and the answer replaces it", async () => {
		const cuePoints = [{ artistLine: 'Nebula Drift', startSeconds: 0, title: 'Opening' }];
		const versionOne = {
			byteOffset: 24,
			formatVersion: 1,
			pairCount: 10,
			pairsPerSecond: 172.265625,
			rmsRange: [32, 127],
			url: 'https://api.test/a.peaks',
		};
		const answered: TrackDetail = { cuePoints, waveform };
		const first = createStore(() => Promise.resolve(strip), { isPersistent: true });

		first.getState().loadQueue([makeTrack('a')]);
		await settle();
		testStorage.setItem(
			queueDetailStorageKey,
			JSON.stringify({ a: { cuePoints, peaks: versionOne, waveformOverview: 'M8w=' } }),
		);

		const answer = Promise.withResolvers<TrackDetail>();
		const second = createStore(() => answer.promise, { isPersistent: true });

		expect(second.getState().details.get('a')).toStrictEqual({ cuePoints });

		answer.resolve(answered);
		await settle();

		expect(second.getState().details.get('a')).toBe(answered);
	});

	test('an idle tab never deletes the detail another tab saved', () => {
		const store = createStore(() => Promise.resolve(strip), { isPersistent: true });
		const saved = JSON.stringify({ a: strip });

		testStorage.setItem(queueDetailStorageKey, saved);

		store.getState().refreshQueue([makeTrack('a')]);
		store.getState().clearQueue();
		store.getState().removeAt(0);
		store.getState().toggleShuffle();
		store.getState().configure({
			urls: { stream: () => Promise.resolve({ status: 'capped' }) },
		});

		const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

		document.dispatchEvent(new Event('visibilitychange'));
		visibility.mockRestore();
		window.dispatchEvent(new Event('pagehide'));

		expect(testStorage.getItem(queueDetailStorageKey)).toBe(saved);
	});

	test('restores a queued detail before the host is asked, and keeps it when the host fails', async () => {
		const first = createStore(() => Promise.resolve(strip), { isPersistent: true });

		first.getState().loadQueue([makeTrack('a')]);
		await settle();

		const second = createStore(offline, { isPersistent: true });

		expect(isDetailPending(second.getState())).toBe(false);
		expect(second.getState().details.get('a')).toStrictEqual(strip);

		await settle();

		expect(second.getState().details.get('a')).toStrictEqual(strip);
	});

	test('replaces a restored detail with a newer answer, in the store and in storage', async () => {
		const newer: TrackDetail = { waveform: { ...waveform, overview: 'gIA=' } };
		const first = createStore(() => Promise.resolve(strip), { isPersistent: true });

		first.getState().loadQueue([makeTrack('a')]);
		await settle();

		const second = createStore(() => Promise.resolve(newer), { isPersistent: true });

		await settle();

		expect(second.getState().details.get('a')).toBe(newer);
		expect(JSON.parse(testStorage.getItem(queueDetailStorageKey) ?? '{}')).toStrictEqual({
			a: newer,
		});
	});

	test('writes nothing back when the host answers with what storage already held', async () => {
		const first = createStore(() => Promise.resolve(strip), { isPersistent: true });

		first.getState().loadQueue([makeTrack('a')]);
		await settle();

		const setItem = vi.spyOn(testStorage, 'setItem');
		const second = createStore(() => Promise.resolve({ ...strip }), { isPersistent: true });

		await settle();

		expect(second.getState().details.get('a')).toStrictEqual(strip);
		expect(setItem).not.toHaveBeenCalled();

		setItem.mockRestore();
	});

	test('clears the entry as the queue empties', async () => {
		const store = createStore(() => Promise.resolve(strip), { isPersistent: true });

		store.getState().loadQueue([makeTrack('a')]);
		await settle();

		expect(testStorage.getItem(queueDetailStorageKey)).not.toBeNull();

		store.getState().clearQueue();

		expect(testStorage.getItem(queueDetailStorageKey)).toBeNull();
	});
});
