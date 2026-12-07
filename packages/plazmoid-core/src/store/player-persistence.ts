import type { PlayerStorage } from '#lib/storage.ts';
import type { NextQueueId } from '#queue/queue-state.ts';
import type { MetadataIntake } from '#store/metadata-intake.ts';
import type { PlayerState, PlayerStore, PlayerStoreApi } from '#store/player-types.ts';
import type { QueuedTrack, Track, TrackDetail } from '#types.ts';

import { queueDetailStorageKey, queueStorageKey, queueTracksStorageKey } from '#constants.ts';
import { isRecord } from '#lib/is-record.ts';
import { readStored, removeStored, writeStored } from '#lib/storage.ts';
import { shuffledQueue, stampQueue } from '#queue/queue-state.ts';
import { toDurationSeconds } from '#queue/queue.ts';
import { displayedDetail, displayedTrack } from '#store/selectors.ts';
import { toStoredDetail, toStoredTrack } from '#store/stored-shapes.ts';

export interface PlayerPersistence {
	// Seeded from the store's initial state, so the restored queue is never written back
	bind: (api: PlayerStoreApi) => void;
	// Positioned, with nothing loaded and nothing playing
	restore: () => RestoredQueue | undefined;
}

type RestoredQueue = Pick<
	PlayerState,
	| 'currentIndex'
	| 'currentTimeSeconds'
	| 'details'
	| 'durationSeconds'
	| 'isShuffling'
	| 'playOrder'
	| 'queue'
>;

interface StoredQueue {
	currentIndex: number | undefined;
	currentTimeSeconds: number;
	isShuffling: boolean;
	playOrder: Array<number> | undefined;
	queue: Array<Track>;
}

interface StoredOrder extends Pick<
	PlayerState,
	'currentIndex' | 'currentTimeSeconds' | 'isShuffling' | 'playOrder'
> {
	trackIds: Array<string>;
}

// Per store rather than per module, so a second store never inherits a pending write
export function createPlayerPersistence({
	intake,
	nextQueueId,
	storage,
}: {
	intake: MetadataIntake;
	nextQueueId: NextQueueId;
	storage: PlayerStorage | undefined;
}): PlayerPersistence {
	let persistedDetail: TrackDetail | undefined;
	let persistedDetailId: string | undefined;
	let persistedIndex: number | undefined;
	let persistedTracks: ReadonlySet<QueuedTrack> = new Set();
	let persistedOrder: Array<number> = [];
	let persistedQueue: Array<QueuedTrack> = [];

	// A tab leaving with a queue it never touched would overwrite whatever another tab saved since
	let hasUnsavedPosition = false;

	// An empty store writes nothing, so a tab unloading idle never deletes a queue another tab saved
	function writeQueue({
		currentIndex,
		currentTimeSeconds,
		isShuffling,
		playOrder,
		queue,
	}: PlayerState): void {
		hasUnsavedPosition = false;
		if (queue.length === 0) return;

		if (
			queue.length !== persistedTracks.size ||
			queue.some((track) => !persistedTracks.has(track))
		) {
			persistedTracks = new Set(queue);
			writeStored(
				storage,
				queueTracksStorageKey,
				JSON.stringify(Object.fromEntries(queue.map((track) => [track.trackId, track]))),
			);
		}

		writeStored(
			storage,
			queueStorageKey,
			JSON.stringify({
				currentIndex,
				currentTimeSeconds,
				isShuffling,
				playOrder,
				trackIds: queue.map((track) => track.trackId),
			} satisfies StoredOrder),
		);
	}

	function persistDetail(state: PlayerStore): void {
		const trackId = displayedTrack(state)?.trackId;
		const detail = displayedDetail(state);

		if (trackId === persistedDetailId && detail === persistedDetail) return;

		persistedDetailId = trackId;
		persistedDetail = detail;
		writeDetail(storage, trackId, detail);
	}

	// Queue changes write straight away; the position drifting between them goes out when the page is left
	function persistQueue(state: PlayerStore): void {
		const { currentIndex, playOrder, queue } = state;

		if (
			queue === persistedQueue &&
			currentIndex === persistedIndex &&
			playOrder === persistedOrder
		) {
			return;
		}

		const hasEmptied = queue.length === 0 && persistedQueue.length > 0;

		persistedQueue = queue;
		persistedIndex = currentIndex;
		persistedOrder = playOrder;

		if (!hasEmptied) {
			writeQueue(state);
			return;
		}

		persistedTracks = new Set();
		removeStored(storage, queueStorageKey);
		removeStored(storage, queueTracksStorageKey);
	}

	return {
		bind(api) {
			const state = api.getState();

			({ currentIndex: persistedIndex, playOrder: persistedOrder, queue: persistedQueue } = state);
			persistedDetail = displayedDetail(state);
			persistedDetailId = displayedTrack(state)?.trackId;
			persistedTracks = new Set(state.queue);

			api.subscribe((next, previous) => {
				if (next.currentTimeSeconds !== previous.currentTimeSeconds) hasUnsavedPosition = true;

				persistDetail(next);
				persistQueue(next);
			});
			onPageLeft(() => {
				if (hasUnsavedPosition) writeQueue(api.getState());
			});
		},

		restore: () => restoredQueue(storage, { intake, nextQueueId }),
	};
}

function isPermutation(value: unknown, length: number): value is Array<number> {
	if (!Array.isArray(value) || value.length !== length) return false;

	const indices = new Set(value);

	return (
		indices.size === length &&
		[...indices].every((index) => Number.isSafeInteger(index) && index >= 0 && index < length)
	);
}

// Mobile browsers kill a backgrounded tab without `pagehide`, so going hidden flushes too
function onPageLeft(flush: () => void): void {
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') flush();
	});
	window.addEventListener('pagehide', flush);
}

function readStoredDetails(storage: PlayerStorage | undefined): Map<string, TrackDetail> {
	const stored = readStored(storage, queueDetailStorageKey);
	if (stored === undefined) return new Map();

	try {
		const parsed: unknown = JSON.parse(stored);
		const details = new Map<string, TrackDetail>();

		if (!isRecord(parsed)) return details;

		for (const [trackId, value] of Object.entries(parsed)) {
			const detail = toStoredDetail(value);

			if (detail) details.set(trackId, detail);
		}

		return details;
	} catch {
		return new Map();
	}
}

function readStoredTracks(storage: PlayerStorage | undefined): Map<string, unknown> {
	const stored = readStored(storage, queueTracksStorageKey);
	if (stored === undefined) return new Map();

	const parsed: unknown = JSON.parse(stored);

	return new Map(isRecord(parsed) ? Object.entries(parsed) : []);
}

// Only this store writes the entry, so the guard covers a stale or hand-edited one rather than a foreign schema
function readStoredQueue(storage: PlayerStorage | undefined): StoredQueue | undefined {
	const stored = readStored(storage, queueStorageKey);
	if (stored === undefined) return undefined;

	try {
		const parsed = JSON.parse(stored) as Partial<Record<keyof StoredOrder, unknown>>;
		const positions = storedPositions(storage, parsed.trackIds);

		const queue = positions.filter((track) => track !== undefined);
		if (queue.length === 0) return undefined;

		const currentIndex = storedQueueIndex(positions, parsed.currentIndex);
		const isShuffling = parsed.isShuffling === true;

		return {
			currentIndex,
			currentTimeSeconds:
				currentIndex === undefined ? 0 : storedTimeSeconds(parsed.currentTimeSeconds),
			isShuffling,
			playOrder:
				isShuffling && isPermutation(parsed.playOrder, queue.length) ? parsed.playOrder : undefined,
			queue,
		};
	} catch {
		return undefined;
	}
}

function restoredQueue(
	storage: PlayerStorage | undefined,
	{ intake, nextQueueId }: { intake: MetadataIntake; nextQueueId: NextQueueId },
): RestoredQueue | undefined {
	const stored = readStoredQueue(storage);
	if (!stored) return undefined;

	const queue = stampQueue(
		stored.queue.map((track) => intake.track(track)),
		nextQueueId,
	);
	const positioned = { currentIndex: stored.currentIndex, queue };
	const track = stored.currentIndex === undefined ? undefined : stored.queue[stored.currentIndex];
	const details = readStoredDetails(storage);

	for (const [trackId, detail] of details) details.set(trackId, intake.detail(detail));

	return {
		...(stored.playOrder === undefined
			? shuffledQueue({ ...positioned, isShuffling: false, playOrder: [] }, stored.isShuffling)
			: { ...positioned, isShuffling: true, playOrder: stored.playOrder }),
		currentTimeSeconds: stored.currentTimeSeconds,
		details,
		durationSeconds: toDurationSeconds(track),
	};
}

function storedPositions(
	storage: PlayerStorage | undefined,
	trackIds: unknown,
): Array<Track | undefined> {
	if (!Array.isArray(trackIds)) return [];

	const tracks = readStoredTracks(storage);

	return trackIds.map((trackId: unknown) =>
		typeof trackId === 'string' ? toStoredTrack(tracks.get(trackId)) : undefined,
	);
}

function storedQueueIndex(
	positions: ReadonlyArray<Track | undefined>,
	currentIndex: unknown,
): number | undefined {
	if (typeof currentIndex !== 'number' || !Number.isSafeInteger(currentIndex)) return undefined;
	if (positions[currentIndex] === undefined) return undefined;

	return positions.slice(0, currentIndex).filter((track) => track !== undefined).length;
}

function storedTimeSeconds(currentTimeSeconds: unknown): number {
	if (typeof currentTimeSeconds !== 'number' || !Number.isFinite(currentTimeSeconds)) return 0;

	return Math.max(0, currentTimeSeconds);
}

function writeDetail(
	storage: PlayerStorage | undefined,
	trackId: string | undefined,
	detail: TrackDetail | undefined,
): void {
	if (trackId === undefined || detail === undefined || Object.keys(detail).length === 0) {
		removeStored(storage, queueDetailStorageKey);
		return;
	}

	writeStored(storage, queueDetailStorageKey, JSON.stringify({ [trackId]: detail }));
}
