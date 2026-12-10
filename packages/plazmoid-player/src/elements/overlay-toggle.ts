import type { PlayerStore } from '@xsynaptic/plazmoid-core';
import type { PzmButton } from '@xsynaptic/plazmoid-ui';

import { buttonPart } from '#elements/button-part.ts';
import { overlayBodyModule } from '#elements/overlay/overlay-module.ts';
import { playbackStore } from '#elements/player-context.ts';
import { bindPreload } from '#lib/bind-preload.ts';
import { cloneIcon } from '#lib/icons.ts';
import { renderPzmButton } from '#lib/pzm-button.ts';

export const PlayerOverlayToggle = buttonPart(() => ({
	apply: (button: PzmButton, isEmpty: boolean) => {
		button.disabled = isEmpty;
	},
	// The press lands on the view store, which this button never reads, so it is bound here
	connect: (button, { report, store, view }, signal) => {
		bindPreload({ preload: overlayBodyModule.preload, store, trigger: button }, signal);
		button.addEventListener(
			'click',
			() => {
				const isOpening = !view.getState().isOverlayOpen;

				view.getState().toggleOverlay();
				if (isOpening) report({ action: 'open', part: 'overlay' });
			},
			{ signal },
		);
	},
	label: 'expand',
	render: ({ icons }) => {
		const button = renderPzmButton({
			className: 'pzm-overlay-toggle',
			icons: [cloneIcon(icons, 'expand')],
		});

		button.setAttribute('popup', 'dialog');

		return button;
	},
	select: isQueueEmpty,
	store: playbackStore,
}));

function isQueueEmpty(state: PlayerStore): boolean {
	return state.queue.length === 0;
}
