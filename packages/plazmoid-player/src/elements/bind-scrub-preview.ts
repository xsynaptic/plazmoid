import type { PzmSlider, PzmWavestrip } from '@xsynaptic/plazmoid-ui';

import type { ViewStore } from '#view/view-store.ts';

export function bindScrubPreview(
	control: PzmSlider | PzmWavestrip,
	preview: ViewStore['setScrubPreview'],
	signal: AbortSignal,
): void {
	const showPreview = (): void => {
		const isShown = control.pointerType === 'touch' && control.revealed;

		preview(isShown ? control.value : undefined);
	};

	control.addEventListener('input', showPreview, { signal });
	control.addEventListener('pzm-reveal', showPreview, { signal });
	signal.addEventListener(
		'abort',
		() => {
			preview(undefined);
		},
		{ once: true },
	);
}
