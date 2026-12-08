import type { PlayerState } from '#store/player-types.ts';
import type { QueuedTrack } from '#types.ts';

import { displayedTrack, nextTrack } from '#store/selectors.ts';

type WindowState = Pick<PlayerState, 'currentIndex' | 'playOrder' | 'queue' | 'urls'>;

// Only the displayed and next tracks are read, so the rest of a long queue costs no requests
export function windowTracks(state: WindowState): Array<QueuedTrack> {
	return [displayedTrack(state), nextTrack(state)].filter((track) => track !== undefined);
}

export function isWindowMoved(state: WindowState, previous: WindowState): boolean {
	return (
		state.queue !== previous.queue ||
		state.currentIndex !== previous.currentIndex ||
		state.playOrder !== previous.playOrder ||
		state.urls !== previous.urls
	);
}
