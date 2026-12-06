import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { PlayerStorage } from '#lib/storage.ts';
import type { PlayerStore, WritablePlayerStoreOptions } from '#store/player-types.ts';
import type { CuePoint, JsonRecord, Track, TrackDetail } from '#types.ts';

import { queueDetailStorageKey, queueStorageKey, queueTracksStorageKey } from '#constants.ts';
import { createMockEngine } from '#engine/audio-engine-mock.ts';
import { createMemoryStorage } from '#lib/storage.ts';
import { createWritablePlayerStore } from '#store/player-store.ts';

function parseBpm(value: unknown): JsonRecord | undefined {
	if (typeof value !== 'object' || value === null) return undefined;

	const bpm: unknown = Reflect.get(value, 'bpm');

	return typeof bpm === 'string' ? { bpm } : undefined;
}

function makeTrack(trackId: string, metadata?: unknown): Track {
	const track: Track = {
		artistLine: 'Nebula Drift',
		releaseTitle: 'Cosmic Drift',
		title: trackId,
		trackId,
	};

	// Built loosely, so a test can hand the store what a host could send at runtime
	return metadata === undefined ? track : Object.assign(track, { metadata });
}

function makeCue(title: string, metadata?: unknown): CuePoint {
	const cue: CuePoint = { artistLine: '', startSeconds: 0, title };

	return metadata === undefined ? cue : Object.assign(cue, { metadata });
}

function createStore(options: WritablePlayerStoreOptions = {}) {
	return createWritablePlayerStore({
		createEngine: createMockEngine().createEngine,
		storage: createMemoryStorage(),
		...options,
	});
}

function storeQueue(storage: PlayerStorage, tracks: ReadonlyArray<Track>): void {
	storage.setItem(
		queueStorageKey,
		JSON.stringify({ currentIndex: 0, trackIds: tracks.map((track) => track.trackId) }),
	);
	storage.setItem(
		queueTracksStorageKey,
		JSON.stringify(Object.fromEntries(tracks.map((track) => [track.trackId, track]))),
	);
}

function metadataOf(state: PlayerStore): Array<unknown> {
	return state.queue.map((track) => track.metadata);
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('track metadata', () => {
	const tracks = [makeTrack('a', { bpm: '128' }), makeTrack('b', { bpm: 128 }), makeTrack('c')];
	const intakes: Array<[string, (state: PlayerStore) => void]> = [
		[
			'loadQueue',
			(state) => {
				state.loadQueue(tracks);
			},
		],
		[
			'playQueue',
			(state) => {
				state.playQueue(tracks, 'a');
			},
		],
		[
			'playTrack',
			(state) => {
				for (const track of tracks) state.playTrack(track);
			},
		],
		[
			'queueTracks',
			(state) => {
				state.queueTracks(tracks);
			},
		],
	];

	test.each(intakes)('%s keeps a track whose metadata the parser refuses', (_name, take) => {
		const store = createStore({ parseTrackMetadata: parseBpm });

		take(store.getState());

		expect(store.getState().queue.map((track) => track.trackId)).toStrictEqual(['a', 'b', 'c']);
		expect(metadataOf(store.getState())).toStrictEqual([{ bpm: '128' }, undefined, undefined]);
		expect(store.getState().queue[1]).not.toHaveProperty('metadata');
	});

	test('refreshQueue parses the fresh copy before comparing it', () => {
		const store = createStore({ parseTrackMetadata: parseBpm });

		store.getState().loadQueue([makeTrack('a', { bpm: '120' })]);
		const restored = store.getState().queue;

		store.getState().refreshQueue([makeTrack('a', { bpm: '120', extra: true })]);
		expect(store.getState().queue).toBe(restored);

		store.getState().refreshQueue([makeTrack('a', { bpm: 120 })]);
		expect(metadataOf(store.getState())).toStrictEqual([undefined]);
	});

	test('a restored queue keeps a track whose stored metadata the parser refuses', () => {
		const storage = createMemoryStorage();

		storeQueue(storage, [makeTrack('a', { bpm: 90 }), makeTrack('b', { bpm: '140' })]);

		const store = createStore({ parseTrackMetadata: parseBpm, storage });

		expect(store.getState().queue.map((track) => track.trackId)).toStrictEqual(['a', 'b']);
		expect(metadataOf(store.getState())).toStrictEqual([undefined, { bpm: '140' }]);
	});

	test('a payload with fresh metadata heals a restored queue', () => {
		const storage = createMemoryStorage();

		storeQueue(storage, [makeTrack('a', { bpm: '120' })]);

		const store = createStore({ parseTrackMetadata: parseBpm, storage });

		store.getState().refreshQueue([makeTrack('a', { bpm: '124' })]);

		expect(metadataOf(store.getState())).toStrictEqual([{ bpm: '124' }]);
	});

	test('a throwing parser refuses the metadata and is reported', () => {
		const report = vi.fn();

		vi.stubGlobal('reportError', report);
		const failure = new Error('parser');
		const store = createStore({
			parseTrackMetadata: () => {
				throw failure;
			},
		});

		store.getState().loadQueue([makeTrack('a', { bpm: '128' })]);

		expect(store.getState().queue.map((track) => track.trackId)).toStrictEqual(['a']);
		expect(metadataOf(store.getState())).toStrictEqual([undefined]);
		expect(report).toHaveBeenCalledWith(failure);
	});

	test('with no parser, JSON metadata passes through and anything else is dropped', () => {
		// eslint-disable-next-line unicorn/no-null -- JSON's own null, which the record must keep
		const metadata = { bpm: '128', nested: { isLive: false, rating: null }, tags: ['psy'] };
		const store = createStore();

		store
			.getState()
			.loadQueue([
				makeTrack('a', metadata),
				makeTrack('b', { at: new Date(0) }),
				makeTrack('c', ['128']),
				makeTrack('d', { bpm: NaN }),
			]);

		expect(metadataOf(store.getState())).toStrictEqual([metadata, undefined, undefined, undefined]);
	});

	test('a parser never sees metadata that is not a JSON record', () => {
		const parse = vi.fn(parseBpm);
		const store = createStore({ parseTrackMetadata: parse });

		store.getState().loadQueue([makeTrack('a', new Map([['bpm', '128']]))]);

		expect(parse).not.toHaveBeenCalled();
		expect(metadataOf(store.getState())).toStrictEqual([undefined]);
	});
});

describe('cue metadata', () => {
	const cuePoints = [
		makeCue('one', { bpm: '140' }),
		makeCue('two', { bpm: 140 }),
		makeCue('three'),
	];

	test('a landing detail keeps a cue point whose metadata the parser refuses', async () => {
		const store = createStore({ parseCueMetadata: parseBpm });

		store.getState().configure({
			urls: {
				detail: () => Promise.resolve({ cuePoints }),
				stream: () => Promise.resolve({ sources: [{ url: 'https://api.test/a' }], status: 'ok' }),
			},
		});
		store.getState().loadQueue([makeTrack('a')]);
		await vi.advanceTimersByTimeAsync(0);

		const landed = store.getState().details.get('a')?.cuePoints;

		expect(landed?.map((cue) => cue.title)).toStrictEqual(['one', 'two', 'three']);
		expect(landed?.map((cue) => cue.metadata)).toStrictEqual([
			{ bpm: '140' },
			undefined,
			undefined,
		]);
	});

	test('a restored detail keeps a cue point whose stored metadata the parser refuses', () => {
		const storage = createMemoryStorage();
		const detail: TrackDetail = { cuePoints };

		storeQueue(storage, [makeTrack('a')]);
		storage.setItem(queueDetailStorageKey, JSON.stringify({ a: detail }));

		const store = createStore({ parseCueMetadata: parseBpm, storage });
		const restored = store.getState().details.get('a')?.cuePoints;

		expect(restored?.map((cue) => cue.metadata)).toStrictEqual([
			{ bpm: '140' },
			undefined,
			undefined,
		]);
	});

	test('a throwing parser refuses the cue metadata and is reported', async () => {
		const report = vi.fn();

		vi.stubGlobal('reportError', report);
		const store = createStore({
			parseCueMetadata: () => {
				throw new Error('parser');
			},
		});

		store.getState().configure({
			urls: {
				detail: () => Promise.resolve({ cuePoints: [makeCue('one', { bpm: '140' })] }),
				stream: () => Promise.resolve({ sources: [{ url: 'https://api.test/a' }], status: 'ok' }),
			},
		});
		store.getState().loadQueue([makeTrack('a')]);
		await vi.advanceTimersByTimeAsync(0);

		expect(store.getState().details.get('a')?.cuePoints).toStrictEqual([makeCue('one')]);
		expect(report).toHaveBeenCalledOnce();
	});

	test.each([
		['cue points that are not a list', { cuePoints: {} }],
		// eslint-disable-next-line unicorn/no-null -- the null a host's JSON can carry
		['a cue point that is not a record', { cuePoints: [null] }],
	])('a detail with %s still lands, so the bar stops waiting', async (_kind, answer) => {
		const store = createStore({ parseCueMetadata: parseBpm });

		store.getState().configure({
			urls: {
				// A resolver that breaks its contract, as a host's JSON can
				detail: () => Promise.resolve(answer as TrackDetail),
				stream: () => Promise.resolve({ sources: [{ url: 'https://api.test/a' }], status: 'ok' }),
			},
		});
		store.getState().loadQueue([makeTrack('a')]);
		await vi.advanceTimersByTimeAsync(0);

		expect(store.getState().details.get('a')).toBe(answer);
	});
});
