import type { PzmSlider, PzmWavestrip } from '@xsynaptic/plazmoid-ui';

import { readRegions } from '#scripts/read-regions.ts';

for (const control of document.querySelectorAll<PzmSlider | PzmWavestrip>(
	':is(pzm-slider, pzm-wavestrip)[data-buffered]',
)) {
	control.buffered = readRegions(control.dataset.buffered);
}
