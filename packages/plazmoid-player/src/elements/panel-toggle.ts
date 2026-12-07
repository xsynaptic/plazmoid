import type { SonicButton } from '@xsynaptic/sonic-ui';

import { bind, displayedTrack } from '@xsynaptic/plazmoid-core';

import type { ViewStore } from '#view/view-store.ts';

import { buttonPart } from '#elements/button-part.ts';
import { panelSurfaceModule } from '#elements/panel/panel-module.ts';
import { viewStore } from '#elements/player-context.ts';
import { bindPreload } from '#lib/bind-preload.ts';
import { cloneIcon } from '#lib/icons.ts';
import { renderSonicButton } from '#lib/sonic-button.ts';

export const PlayerPanelToggle = buttonPart(() => ({
	apply: (button: SonicButton, isOpen: boolean) => {
		button.pressed = isOpen;
	},
	connect: (button, { store }, signal) => {
		bind(
			store,
			(state) => displayedTrack(state) !== undefined,
			(hasTrack) => {
				button.disabled = !hasTrack;
			},
			signal,
		);
		bindPreload({ preload: panelSurfaceModule.preload, store, trigger: button }, signal);
	},
	label: 'waveformPanel',
	press: (view, { report }) => {
		const isOpening = !view.isPanelOpen;

		view.togglePanel();
		if (isOpening) report({ action: 'open', part: 'panel' });
	},
	render: ({ icons }) => {
		const button = renderSonicButton({
			className: 'pzm-panel-toggle',
			icons: [cloneIcon(icons, 'waveform')],
		});

		button.latching = true;

		return button;
	},
	select: isPanelOpen,
	store: viewStore,
}));

function isPanelOpen(view: ViewStore): boolean {
	return view.isPanelOpen;
}
