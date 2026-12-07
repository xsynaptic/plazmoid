import type { QueuedTrack, Track } from '#types.ts';

import { isRecord } from '#lib/is-record.ts';
import { identityOrder, shuffledOrder } from '#queue/queue.ts';
import { movedArray } from '#queue/reorder.ts';

export type NextQueueId = () => string;

export interface QueueState {
	currentIndex: number | undefined;
	isShuffling: boolean;
	playOrder: Array<number>;
	queue: Array<QueuedTrack>;
}

interface OrderedQueue {
	currentIndex: number | undefined;
	isShuffling: boolean;
	// The track a shuffled order puts first, which is not always the loaded one
	orderAround: number | undefined;
	queue: Array<QueuedTrack>;
}

export function playedTrack(
	state: QueueState,
	track: QueuedTrack,
): { loadIndex: number; state: QueueState } {
	const queued = indexOfTrack(state.queue, track.trackId);
	if (queued !== undefined) return { loadIndex: queued, state };

	return appended(state, [track]);
}

export function createQueueIds(): NextQueueId {
	let count = 0;

	return () => {
		count += 1;

		return `q${String(count)}`;
	};
}

export function loadedQueue(state: QueueState, tracks: ReadonlyArray<QueuedTrack>): QueueState {
	const queue = [...tracks];

	return ordered({
		currentIndex: undefined,
		isShuffling: state.isShuffling,
		orderAround: undefined,
		queue,
	});
}

export function movedTrack(state: QueueState, from: number, to: number): QueueState {
	return reordered(state, movedArray(state.queue, from, to));
}

export function orderedQueue(
	state: QueueState,
	queueIds: ReadonlyArray<string>,
): QueueState | undefined {
	if (queueIds.length !== state.queue.length) return undefined;

	const unplaced = new Map(state.queue.map((track) => [track.queueId, track]));
	const queue: Array<QueuedTrack> = [];

	for (const queueId of queueIds) {
		const track = unplaced.get(queueId);
		if (!track) return undefined;

		unplaced.delete(queueId);
		queue.push(track);
	}

	if (queue.every((track, index) => track === state.queue[index])) return undefined;

	return reordered(state, queue);
}

export function queuedTracks(
	state: QueueState,
	tracks: ReadonlyArray<QueuedTrack>,
): QueueState | undefined {
	const queuedIds = new Set(state.queue.map((track) => track.trackId));
	const added: Array<QueuedTrack> = [];

	for (const track of tracks) {
		if (queuedIds.has(track.trackId)) continue;

		queuedIds.add(track.trackId);
		added.push(track);
	}

	if (added.length === 0) return undefined;
	if (state.queue.length === 0) return loadedQueue(state, added);

	return appended(state, added).state;
}

// `undefined` when nothing differs, so an unchanged queue is not written back to storage
export function refreshedQueue(
	queue: ReadonlyArray<QueuedTrack>,
	tracks: ReadonlyArray<Track>,
): Array<QueuedTrack> | undefined {
	const byTrackId = new Map<string, Track>();

	for (const track of tracks) {
		if (!byTrackId.has(track.trackId)) byTrackId.set(track.trackId, track);
	}

	const refreshed = queue.map((queued) => {
		const fresh = byTrackId.get(queued.trackId);
		if (!fresh) return queued;

		const candidate = { ...fresh, queueId: queued.queueId };

		return isSameJson(candidate, queued) ? queued : candidate;
	});

	return refreshed.some((track, index) => track !== queue[index]) ? refreshed : undefined;
}

export function removedAt(state: QueueState, index: number): QueueState {
	const queue = state.queue.filter((_, position) => position !== index);

	return {
		currentIndex: remainingIndex(state.currentIndex, index),
		isShuffling: state.isShuffling,
		playOrder: state.isShuffling
			? remainingOrder(state.playOrder, index)
			: identityOrder(queue.length),
		queue,
	};
}

export function shuffledQueue(state: QueueState, isShuffling: boolean): QueueState {
	return ordered({
		currentIndex: state.currentIndex,
		isShuffling,
		orderAround: state.currentIndex,
		queue: state.queue,
	});
}

// Tracks arrive stamped, so identity is assigned once at the edge rather than by every transition
export function startedQueue(
	tracks: ReadonlyArray<QueuedTrack>,
	startTrackId: string | undefined,
	isShuffling: boolean,
): undefined | { loadIndex: number; state: QueueState } {
	if (tracks.length === 0) return undefined;

	const startIndex = startTrackId === undefined ? 0 : indexOfTrack(tracks, startTrackId);
	if (startIndex === undefined) return undefined;

	return {
		loadIndex: startIndex,
		state: ordered({
			currentIndex: undefined,
			isShuffling,
			orderAround: startIndex,
			queue: [...tracks],
		}),
	};
}

export function stampQueue(tracks: ReadonlyArray<Track>, nextId: NextQueueId): Array<QueuedTrack> {
	return tracks.map((track) => ({ ...track, queueId: nextId() }));
}

function appended(
	state: QueueState,
	tracks: ReadonlyArray<QueuedTrack>,
): { loadIndex: number; state: QueueState } {
	const loadIndex = state.queue.length;
	const added = tracks.map((_, offset) => loadIndex + offset);

	return {
		loadIndex,
		state: {
			currentIndex: state.currentIndex,
			isShuffling: state.isShuffling,
			playOrder: [...state.playOrder, ...added],
			queue: [...state.queue, ...tracks],
		},
	};
}

function definedKeys(record: Record<string, unknown>): Array<string> {
	return Object.keys(record).filter((key) => record[key] !== undefined);
}

function indexOfTrack(tracks: ReadonlyArray<Track>, trackId: string): number | undefined {
	const index = tracks.findIndex((track) => track.trackId === trackId);

	return index === -1 ? undefined : index;
}

export function isSameJson(left: unknown, right: unknown): boolean {
	if (left === right) return true;

	if (Array.isArray(left) && Array.isArray(right)) {
		return (
			left.length === right.length && left.every((value, index) => isSameJson(value, right[index]))
		);
	}

	if (!isRecord(left) || !isRecord(right)) return false;

	const leftKeys = definedKeys(left);

	return (
		leftKeys.length === definedKeys(right).length &&
		leftKeys.every((key) => isSameJson(left[key], right[key]))
	);
}

function ordered({ currentIndex, isShuffling, orderAround, queue }: OrderedQueue): QueueState {
	return {
		currentIndex,
		isShuffling,
		playOrder: isShuffling ? shuffledOrder(queue.length, orderAround) : identityOrder(queue.length),
		queue,
	};
}

// Indices follow their entries, so the loaded track and a shuffled sequence play on as they were
function reordered(state: QueueState, queue: Array<QueuedTrack>): QueueState {
	const positions = new Map(queue.map((track, index) => [track.queueId, index]));

	function followed(index: number): number {
		const queueId = state.queue[index]?.queueId;

		return (queueId === undefined ? undefined : positions.get(queueId)) ?? index;
	}

	return {
		currentIndex: state.currentIndex === undefined ? undefined : followed(state.currentIndex),
		isShuffling: state.isShuffling,
		playOrder: state.isShuffling
			? state.playOrder.map((index) => followed(index))
			: identityOrder(queue.length),
		queue,
	};
}

function remainingIndex(currentIndex: number | undefined, removed: number): number | undefined {
	if (currentIndex === undefined || currentIndex === removed) return undefined;

	return removed < currentIndex ? currentIndex - 1 : currentIndex;
}

function remainingOrder(playOrder: ReadonlyArray<number>, removed: number): Array<number> {
	return playOrder
		.filter((position) => position !== removed)
		.map((position) => (position > removed ? position - 1 : position));
}
