import type { PzmButton, PzmWaveform } from '@xsynaptic/plazmoid-ui';

import { bindZoom } from '#scripts/zoom.ts';

const zoomLadder = [20, 30, 45, 70, 105, 160, 240];

for (const group of document.querySelectorAll('[data-zoom-specimen]')) {
	const waveform = group.querySelector<PzmWaveform>('pzm-waveform');

	if (waveform) {
		bindZoom({
			buttons: [...group.querySelectorAll<PzmButton>('[data-zoom]')],
			ladder: zoomLadder,
			start: 3,
			waveform,
		});
	}
}
