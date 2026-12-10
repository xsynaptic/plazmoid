import type { PzmButton } from '@xsynaptic/plazmoid-ui';

import type { LevelView } from '#elements/volume-level.ts';

import { buttonPart } from '#elements/button-part.ts';
import { playbackStore } from '#elements/player-context.ts';
import { muteLabel, selectLevel } from '#elements/volume-level.ts';
import { legendIcons, renderPzmButton } from '#lib/pzm-button.ts';

export const PlayerMuteButton = buttonPart(() => ({
	apply: (button: PzmButton, view: LevelView, labels) => {
		button.setAttribute('aria-label', muteLabel(view, labels));
		button.legend = view.icon;
	},
	press: (state) => {
		state.toggleMuted();
	},
	render: ({ icons }) =>
		renderPzmButton({
			icons: legendIcons(icons, ['volumeMuted', 'volumeLow', 'volumeMedium', 'volume']),
		}),
	select: selectLevel,
	store: playbackStore,
}));
