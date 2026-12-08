import type { PlayerStoreApi } from '#store/player-types.ts';

import { bind } from '#lib/bind.ts';

// Called for each element that takes over playback; its signal aborts as another takes over, or with `signal`
export function observeMediaElement(
	store: PlayerStoreApi,
	observe: (element: HTMLMediaElement, signal: AbortSignal) => void,
	signal: AbortSignal,
): void {
	let observing: AbortController | undefined;

	signal.addEventListener('abort', () => observing?.abort(), { once: true });
	// Wrapped, since `shallow` finds no keys on two elements and calls them equal
	bind(
		store,
		(state) => ({ element: state.getMediaElement() }),
		({ element }) => {
			observing?.abort();
			observing = undefined;

			if (element === undefined || signal.aborted) return;

			observing = new AbortController();
			observe(element, observing.signal);
		},
		signal,
	);
}
