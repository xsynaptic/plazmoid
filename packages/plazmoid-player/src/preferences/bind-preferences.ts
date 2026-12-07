import type { PlayerStoreApi } from '@xsynaptic/plazmoid-core';

import { guarded } from '@xsynaptic/plazmoid-core';

import type { PlayerPreferences, PreferenceAdapter } from '#preferences/preference-adapter.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import {
	pickPreferences,
	playerStorePreferenceKeys,
	viewStorePreferenceKeys,
} from '#preferences/preference-keys.ts';

const saveDelayMs = 250;

export function bindPreferences(
	store: PlayerStoreApi,
	view: ViewStoreApi,
	adapter: PreferenceAdapter,
): void {
	const save = guarded((changes: PlayerPreferences) => {
		adapter.save(changes);
	});
	let pending: PlayerPreferences | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function flush(): void {
		clearTimeout(timer);
		timer = undefined;
		if (!pending) return;

		const changes = pending;

		pending = undefined;
		save(changes);
	}

	function queue(changes: PlayerPreferences): void {
		pending = { ...pending, ...changes };
		clearTimeout(timer);
		timer = setTimeout(flush, saveDelayMs);
	}

	function queueChanged(
		state: PlayerPreferences,
		previous: PlayerPreferences,
		keys: ReadonlyArray<keyof PlayerPreferences>,
	): void {
		const changed = keys.filter((key) => state[key] !== previous[key]);

		if (changed.length > 0) queue(pickPreferences(state, changed));
	}

	store.subscribe((state, previous) => {
		queueChanged(state, previous, playerStorePreferenceKeys);
	});
	view.subscribe((state, previous) => {
		queueChanged(state, previous, viewStorePreferenceKeys);
	});

	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') flush();
	});
	window.addEventListener('pagehide', flush);
}
