import type { PzmButton, PzmSlider, PzmWavestrip } from '@xsynaptic/plazmoid-ui';

for (const group of document.querySelectorAll('[data-preview-specimen]')) {
	const strip = group.querySelector<PzmWavestrip>('pzm-wavestrip');
	const slider = group.querySelector<PzmSlider>('pzm-slider');
	const clear = group.querySelector<PzmButton>('pzm-button');
	if (!strip || !slider || !clear) continue;

	const show = (): void => {
		strip.preview = slider.value;
	};

	slider.addEventListener('input', show);
	clear.addEventListener('click', () => {
		strip.preview = undefined;
	});
	show();
}
