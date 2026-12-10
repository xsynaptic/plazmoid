import { PzmButton, PzmSegmented, PzmSlider, PzmSplit } from '@xsynaptic/plazmoid-ui';

import { find } from '#scripts/find.ts';

const modeNames = ['cascade', 'equal', 'proportional'] as const;

function bindDemo(demo: Element): void {
	const split = find(demo, ':scope pzm-split', PzmSplit);
	const mode = find(demo, ':scope [data-split-mode]', PzmSegmented);
	const columns = [...split.children].map((column) => ({
		lock: find(column, ':scope [data-split-lock]', PzmButton),
		member: find(column, ':scope pzm-slider', PzmSlider),
		readout: find(column, ':scope [data-split-readout]', HTMLElement),
	}));

	mode.addEventListener('change', () => {
		const next = modeNames.find((name) => name === mode.value);

		if (next) split.mode = next;
	});
	split.addEventListener('input', () => {
		for (const { member, readout } of columns) readout.textContent = member.valueText;
	});
	for (const { lock, member } of columns) {
		lock.addEventListener('change', () => {
			member.toggleAttribute('data-pzm-locked', lock.pressed);
		});
	}
}

for (const demo of document.querySelectorAll('[data-split-demo]')) bindDemo(demo);
