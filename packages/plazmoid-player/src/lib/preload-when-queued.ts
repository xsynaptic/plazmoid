import type { PlayerStore, PlayerStoreApi } from '@xsynaptic/plazmoid-core';

import { requestIdle } from '#lib/request-idle.ts';

// Touch fires `pointerenter` with the tap, so a toggle's hover preload gives a touch open no head start
export function preloadWhenQueued(store: PlayerStoreApi, preload: () => void): () => void {
	let cancelIdle: (() => void) | undefined;

	const schedule = (state: PlayerStore): void => {
		if (cancelIdle !== undefined || state.queue.length === 0) return;

		unsubscribe();
		cancelIdle = requestIdle(preload);
	};
	const unsubscribe = store.subscribe(schedule);

	schedule(store.getState());

	return () => {
		unsubscribe();
		cancelIdle?.();
	};
}
