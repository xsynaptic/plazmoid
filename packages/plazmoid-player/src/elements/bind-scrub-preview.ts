import type { PzmSlider, PzmWavestrip } from '@xsynaptic/plazmoid-ui';

import type { ViewStore } from '#view/view-store.ts';

export function bindScrubPreview(
	control: PzmSlider | PzmWavestrip,
	preview: ViewStore['setScrubPreview'],
	signal: AbortSignal,
): void {
	const showPreview = (): void => {
		preview(control.pointerType === 'touch' ? control.readoutShown.value : undefined);
	};

	control.addEventListener('pzm-readout', showPreview, { signal });
	signal.addEventListener(
		'abort',
		() => {
			preview(undefined);
		},
		{ once: true },
	);
}
