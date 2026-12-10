import type { PlayerStore } from '@xsynaptic/plazmoid-core';
import type { PzmButton } from '@xsynaptic/plazmoid-ui';

import { bind, displayedTrack } from '@xsynaptic/plazmoid-core';
import { writeAttribute } from '@xsynaptic/plazmoid-ui/element';

import { buttonPart } from '#elements/button-part.ts';
import { controlOrigin, playbackStore } from '#elements/player-context.ts';
import { formatTemplate } from '#lib/format.ts';
import { cloneIcon } from '#lib/icons.ts';
import { renderPzmButton } from '#lib/pzm-button.ts';
import { supersede } from '#lib/supersede.ts';

export const PlayerTrackMenuButton = buttonPart((element) => ({
	// Soft rather than `disabled`, which would drop focus to the page as the queue empties
	apply: (button: PzmButton, title: string | undefined, labels) => {
		button.softDisabled = title === undefined;
		writeAttribute(
			button,
			'aria-label',
			title === undefined ? labels.trackMenuEmpty : formatTemplate(labels.trackMenu, { title }),
		);
	},
	// Bound here, since `press` is not handed the signal the opener needs
	connect: (button, { openTrackMenu, store }, signal) => {
		const pressed = supersede(signal);

		button.addEventListener(
			'click',
			() => {
				const trackId = displayedTrackId(store.getState());
				if (!openTrackMenu || trackId === undefined) return;

				const request = pressed.next();

				bind(
					store,
					displayedTrackId,
					(shown) => {
						if (shown !== trackId) pressed.cancel();
					},
					request,
				);
				openTrackMenu({ anchor: button, origin: controlOrigin(element), signal: request, trackId });
			},
			{ signal },
		);
	},
	render: ({ icons }) =>
		renderPzmButton({ className: 'pzm-track-menu', icons: [cloneIcon(icons, 'more')] }),
	select: displayedTitle,
	store: playbackStore,
}));

function displayedTitle(state: PlayerStore): string | undefined {
	return displayedTrack(state)?.title;
}

function displayedTrackId(state: PlayerStore): string | undefined {
	return displayedTrack(state)?.trackId;
}
