import type { StoreApi } from 'zustand/vanilla';

import type { QueueState } from '#queue/queue-state.ts';
import type { MetadataIntake } from '#store/metadata-intake.ts';
import type { PlaybackController } from '#store/playback-controller.ts';
import type { PlayerPersistence } from '#store/player-persistence.ts';
import type { PlayerActions, PlayerStore } from '#store/player-types.ts';
import type { Track, TrackDetail } from '#types.ts';

import {
	createQueueIds,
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
import { toDurationSeconds } from '#queue/queue.ts';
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
	persistence,
	playback,
}: {
	api: StoreApi<PlayerStore>;
	intake: MetadataIntake;
	persistence: PlayerPersistence;
	playback: PlaybackController;
}): QueueActions & { hydrateQueue: () => void } {
	const { getState: get, setState: set } = api;

	const nextQueueId = createQueueIds();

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

		// Positioned, with nothing loaded and nothing playing
		hydrateQueue: () => {
			const stored = persistence.readQueue();
			if (!stored) return;

			const restored = {
				...loadedQueue(queueState(), stamped(stored.queue)),
				currentIndex: stored.currentIndex,
			};
			const track =
				stored.currentIndex === undefined ? undefined : stored.queue[stored.currentIndex];

			set({
				...(stored.playOrder === undefined
					? shuffledQueue(restored, stored.isShuffling)
					: { ...restored, isShuffling: true, playOrder: stored.playOrder }),
				currentTimeSeconds: stored.currentTimeSeconds,
				details: takenDetails(persistence, intake),
				durationSeconds: toDurationSeconds(track),
				status: 'idle',
			});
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

function takenDetails(
	persistence: PlayerPersistence,
	intake: MetadataIntake,
): Map<string, TrackDetail> {
	const details = persistence.readDetails();

	for (const [trackId, detail] of details) details.set(trackId, intake.detail(detail));

	return details;
}
