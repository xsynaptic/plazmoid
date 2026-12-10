import type { PzmButton } from '@xsynaptic/plazmoid-ui';

for (const button of document.querySelectorAll<PzmButton>('pzm-button[data-two-colour]')) {
	button.addEventListener('change', () => {
		button
			.querySelector(':scope > .pzm-led')
			?.setAttribute('data-pzm-lit', button.pressed ? '' : 'ok');
	});
}
