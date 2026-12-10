import type { PlayerStoreApi } from '@xsynaptic/plazmoid-core';
import type { PzmSlider, PzmWaveform, PzmWavestrip } from '@xsynaptic/plazmoid-ui';

import { bind } from '@xsynaptic/plazmoid-core';

export function bindSeek(
	control: PzmSlider | PzmWaveform | PzmWavestrip,
	store: PlayerStoreApi,
	signal: AbortSignal,
): void {
	control.addEventListener(
		'change',
		() => {
			store.getState().seek(control.value);
		},
		{ signal },
	);
	bind(
		store,
		(state) => state.currentTimeSeconds,
		(seconds) => {
			control.value = seconds;
		},
		signal,
	);
}
