import type { PzmButton, PzmWaveform } from '@xsynaptic/plazmoid-ui';

import { bindZoom } from '#scripts/zoom.ts';

for (const group of document.querySelectorAll('[data-zoom-specimen]')) {
	const waveform = group.querySelector<PzmWaveform>('pzm-waveform');

	if (waveform) {
		bindZoom({ buttons: [...group.querySelectorAll<PzmButton>('[data-zoom]')], waveform });
	}
}
