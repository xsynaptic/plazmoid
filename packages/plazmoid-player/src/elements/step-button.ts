import type { PlayerStore } from '@xsynaptic/plazmoid-core';
import type { PzmButton } from '@xsynaptic/plazmoid-ui';

import { canStepBack, canStepForward, stepPress } from '@xsynaptic/plazmoid-core';

import { buttonPart } from '#elements/button-part.ts';
import { controlOrigin, playbackStore } from '#elements/player-context.ts';
import { cloneIcon } from '#lib/icons.ts';
import { renderPzmButton } from '#lib/pzm-button.ts';

type StepDirection = keyof typeof stepSelectors;

const stepSelectors = {
	next: canStepForward,
	previous: canStepBack,
} as const satisfies Record<'next' | 'previous', (state: PlayerStore) => boolean>;

export const PlayerStepButton = buttonPart((element) => {
	const direction = readDirection(element);

	return {
		// Soft rather than `disabled`, which would drop focus to the page on the last step
		apply: (button: PzmButton, isEnabled: boolean) => {
			button.softDisabled = !isEnabled;
		},
		label: direction,
		press: (state: PlayerStore, { report, store }) => {
			state[direction]();
			report(stepPress(store.getState(), direction, controlOrigin(element)));
		},
		render: ({ icons }) =>
			renderPzmButton({ className: 'pzm-step-button', icons: [cloneIcon(icons, direction)] }),
		select: stepSelectors[direction],
		store: playbackStore,
	};
});

function readDirection(element: Element): StepDirection {
	const direction = element.getAttribute('direction');
	if (direction === 'next' || direction === 'previous') return direction;

	throw new Error(`<${element.localName}> needs a direction of next or previous`);
}
