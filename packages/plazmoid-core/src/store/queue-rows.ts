import type { StoreApi } from 'zustand/vanilla';

import type { PlayerStore } from '#store/player-types.ts';
import type { Track } from '#types.ts';

import { isWindowMoved, windowTracks } from '#store/queue-window.ts';
import { resolveTracks } from '#store/resolve-tracks.ts';

// A restored row can predate this build; each is asked for once per document
export function bindQueueRows(api: StoreApi<PlayerStore>): void {
	const restored = api.getState().queue;
	const restoredQueueIds = new Set(restored.map((track) => track.queueId));
	const stale = new Set(restored.map((track) => track.trackId));
	if (stale.size === 0) return;

	async function land(
		trackIds: ReadonlyArray<string>,
		resolving: Promise<Array<Track> | undefined>,
	): Promise<void> {
		let tracks: Array<Track> | undefined;

		try {
			tracks = await resolving;
		} catch {
			return;
		}

		if (!tracks) return;

		api.getState().refreshQueue(tracks);

		const answered = new Set(tracks.map((track) => track.trackId));
		const { queue, removeAt } = api.getState();

		for (let index = queue.length - 1; index >= 0; index -= 1) {
			const track = queue[index];

			if (
				track &&
				restoredQueueIds.has(track.queueId) &&
				trackIds.includes(track.trackId) &&
				!answered.has(track.trackId)
			) {
				removeAt(index);
			}
		}
	}

	function heal(): void {
		const state = api.getState();
		const queuedIds = new Set(state.queue.map((track) => track.trackId));

		// A track removed and queued again already carries a fresh row
		for (const trackId of stale) {
			if (!queuedIds.has(trackId)) stale.delete(trackId);
		}

		const resolve = state.urls?.tracks;
		if (!resolve) return;

		const trackIds = windowTracks(state)
			.map((track) => track.trackId)
			.filter((trackId) => stale.has(trackId));
		if (trackIds.length === 0) return;

		for (const trackId of trackIds) stale.delete(trackId);

		void land(trackIds, resolveTracks(resolve, trackIds));
	}

	heal();

	const unsubscribe = api.subscribe((state, previous) => {
		if (!isWindowMoved(state, previous)) return;

		heal();
		if (stale.size === 0) unsubscribe();
	});
}
