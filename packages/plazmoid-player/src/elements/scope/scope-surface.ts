import type { PlayerStoreApi } from '@xsynaptic/plazmoid-core';

import { PzmWaveform } from '@xsynaptic/plazmoid-ui';
import '@xsynaptic/plazmoid-ui/define/wave-tint';
import { defineOnce, observeResize } from '@xsynaptic/plazmoid-ui/element';

import { bindLoadedWaveform } from '#waveform/bind-loaded-waveform.ts';

const windowSeconds = 1;

export interface ScopeSurface {
	trace: (isTracing: boolean) => void;
}

export function connectScopeSurface(
	box: HTMLElement,
	store: PlayerStoreApi,
	signal: AbortSignal,
): ScopeSurface {
	defineOnce('pzm-waveform', PzmWaveform);

	const waveform = document.createElement('pzm-waveform');

	waveform.hidePending = true;
	waveform.inert = true;
	waveform.reducedMotion = 'scroll';
	box.replaceChildren(waveform);

	observeResize(
		box,
		() => {
			if (box.clientWidth > 0) waveform.zoom = box.clientWidth / windowSeconds;
		},
		signal,
	);
	bindLoadedWaveform(waveform, store, signal);

	return {
		trace: (isTracing) => {
			waveform.playing = isTracing;
		},
	};
}
