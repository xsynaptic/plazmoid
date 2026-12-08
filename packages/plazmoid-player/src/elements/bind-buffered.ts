import type { PlayerStoreApi } from '@xsynaptic/plazmoid-core';
import type { SonicSlider, SonicWavestrip } from '@xsynaptic/sonic-ui';

import { observeMediaElement } from '@xsynaptic/plazmoid-core';

const bufferedEvents = ['emptied', 'loadeddata', 'progress', 'suspend'] as const;

export function bindBuffered(
	control: SonicSlider | SonicWavestrip,
	store: PlayerStoreApi,
	signal: AbortSignal,
): void {
	control.buffered = undefined;
	observeMediaElement(
		store,
		(element, elementSignal) => {
			const showBuffered = (): void => {
				control.buffered = element.buffered;
			};

			for (const type of bufferedEvents) {
				element.addEventListener(type, showBuffered, { signal: elementSignal });
			}
			showBuffered();
		},
		signal,
	);
}
