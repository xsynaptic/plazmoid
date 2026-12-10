import type { PzmButton } from '@xsynaptic/plazmoid-ui';

for (const button of document.querySelectorAll<PzmButton>('pzm-button[data-legends]')) {
	const legends = (button.dataset.legends ?? '').split(' ');

	button.addEventListener('click', () => {
		const next = legends.indexOf(button.legend ?? '') + 1;

		button.legend = legends[next % legends.length];
	});
}
