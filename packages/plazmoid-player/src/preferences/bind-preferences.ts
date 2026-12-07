import type { PlayerStoreApi } from '@xsynaptic/plazmoid-core';

import { guarded } from '@xsynaptic/plazmoid-core';

import type { PlayerPreferences, PreferenceAdapter } from '#preferences/preference-adapter.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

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

	store.subscribe((state, previous) => {
		if (state.isMuted !== previous.isMuted) queue({ isMuted: state.isMuted });
		if (state.volume !== previous.volume) queue({ volume: state.volume });
	});
	view.subscribe((state, previous) => {
		if (state.panelPxPerSecond !== previous.panelPxPerSecond) {
			queue({ panelPxPerSecond: state.panelPxPerSecond });
		}
		if (state.timeMode !== previous.timeMode) queue({ timeMode: state.timeMode });
		if (state.waveformTheme !== previous.waveformTheme) {
			queue({ waveformTheme: state.waveformTheme });
		}
	});

	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') flush();
	});
	window.addEventListener('pagehide', flush);
}
