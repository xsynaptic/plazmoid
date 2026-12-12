import type { PzmButton, PzmWaveform } from '@xsynaptic/plazmoid-ui';

interface Zoom {
	buttons: Array<PzmButton>;
	waveform: PzmWaveform;
}

export function bindZoom({ buttons, waveform }: Zoom): void {
	function render(): void {
		for (const button of buttons) {
			button.softDisabled = !waveform.canStepZoom(Number(button.dataset.zoom));
		}
	}

	for (const button of buttons) {
		button.addEventListener('click', () => {
			waveform.stepZoom(Number(button.dataset.zoom));
		});
	}
	waveform.addEventListener('pzm-zoom', render);
	render();
}
