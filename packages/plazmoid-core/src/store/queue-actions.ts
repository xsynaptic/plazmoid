import type { StoreApi } from 'zustand/vanilla';

import type { NextQueueId, QueueState } from '#queue/queue-state.ts';
import type { MetadataIntake } from '#store/metadata-intake.ts';
import type { PlaybackController } from '#store/playback-controller.ts';
import type { PlayerActions, PlayerStore } from '#store/player-types.ts';
import type { Track } from '#types.ts';

import {
	loadedQueue,
	movedTrack,
	orderedQueue,
	playedTrack,
	queuedTracks,
	refreshedQueue,
	removedAt,
	shuffledQueue,
	stampQueue,
	startedQueue,
} from '#queue/queue-state.ts';
import { canMove } from '#queue/reorder.ts';

type QueueActions = Pick<
	PlayerActions,
	| 'clearQueue'
	| 'loadQueue'
	| 'moveTrack'
	| 'playQueue'
	| 'playTrack'
	| 'queueTracks'
	| 'refreshQueue'
	| 'removeAt'
	| 'setQueueOrder'
	| 'toggleShuffle'
>;

export function createQueueActions({
	api,
	intake,
	nextQueueId,
	playback,
}: {
	api: StoreApi<PlayerStore>;
	intake: MetadataIntake;
	nextQueueId: NextQueueId;
	playback: PlaybackController;
}): QueueActions {
	const { getState: get, setState: set } = api;

	function queueState(): QueueState {
		const { currentIndex, isShuffling, playOrder, queue } = get();

		return { currentIndex, isShuffling, playOrder, queue };
	}

	function taken(tracks: ReadonlyArray<Track>): Array<Track> {
		return tracks.map((track) => intake.track(track));
	}

	function stamped(tracks: ReadonlyArray<Track>) {
		return stampQueue(taken(tracks), nextQueueId);
	}

	function playFrom({ loadIndex, state }: { loadIndex: number; state: QueueState }): void {
		set(state);
		get().playAt(loadIndex);
	}

	return {
		clearQueue: () => {
			playback.unload();
			set({ currentIndex: undefined, durationSeconds: undefined, playOrder: [], queue: [] });
		},

		loadQueue: (tracks) => {
			if (tracks.length === 0) return;

			playback.unload();
			set({ ...loadedQueue(queueState(), stamped(tracks)), durationSeconds: undefined });
		},

		moveTrack: (from, to) => {
			const state = queueState();
			if (!canMove(state.queue.length, from, to)) return;

			set(movedTrack(state, from, to));
		},

		// Worked out before the clear, so a start id the tracks lack leaves the running queue alone
		playQueue: (tracks, startTrackId) => {
			const started = startedQueue(stamped(tracks), startTrackId, get().isShuffling);
			if (!started) return;

			get().clearQueue();
			playFrom(started);
		},

		playTrack: (track) => {
			playFrom(playedTrack(queueState(), { ...intake.track(track), queueId: nextQueueId() }));
		},

		queueTracks: (tracks) => {
			const queued = queuedTracks(queueState(), stamped(tracks));

			if (queued) set(queued);
		},

		refreshQueue: (tracks) => {
			const queue = refreshedQueue(get().queue, taken(tracks));

			if (queue) set({ queue });
		},

		removeAt: (index) => {
			const state = queueState();
			if (index < 0 || index >= state.queue.length) return;

			if (index === state.currentIndex) {
				playback.unload();
				set({ ...removedAt(state, index), durationSeconds: undefined });
				return;
			}

			set(removedAt(state, index));
		},

		setQueueOrder: (queueIds) => {
			const ordered = orderedQueue(queueState(), queueIds);

			if (ordered) set(ordered);
		},

		toggleShuffle: () => {
			const state = queueState();

			set(shuffledQueue(state, !state.isShuffling));
		},
	};
}
