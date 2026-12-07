import type { SonicButton } from '@xsynaptic/sonic-ui';

import { bind } from '@xsynaptic/plazmoid-core';

import type { PlayerContext } from '#elements/player-context.ts';
import type { PanelControlsParts, PlayerIcons } from '#types.ts';

import { renderWaveformThemeSwitcher } from '#elements/panel/waveform-theme-switcher.ts';
import { playerContext } from '#elements/player-context.ts';
import { PlayerElement } from '#elements/player-element.ts';
import { bindRegion } from '#elements/region.ts';
import { cloneIcon } from '#lib/icons.ts';
import { template } from '#lib/render.ts';
import { renderSonicButton } from '#lib/sonic-button.ts';
import { stepPanelZoom } from '#view/zoom-levels.ts';

interface ZoomPair {
	zoomIn: SonicButton;
	zoomOut: SonicButton;
}

const renderControls = template('<div class="pzm-panel-controls"></div>', HTMLDivElement);

export class PlayerPanelControls extends PlayerElement {
	readonly #controls = renderControls();

	protected connect(signal: AbortSignal): void {
		const context = playerContext(this);
		const { root, view } = context;
		const panelControls = context.panelControls ?? stockPanelControls;
		const controls = this.#controls;

		this.appendOnce(controls);
		bindRegion(
			{
				draw: ({ container, signal: drawnSignal }) => {
					const parts: PanelControlsParts = {
						...renderZoomPair(context, drawnSignal),
						container,
						signal: drawnSignal,
						view,
						waveformTheme: renderWaveformThemeSwitcher(context, container, drawnSignal),
					};

					return { fallback: stockPanelControls(parts), nodes: () => panelControls(parts) };
				},
				element: this,
				root,
				target: controls,
			},
			signal,
		);
	}
}

function stockPanelControls({ view, waveformTheme, zoomIn, zoomOut }: PanelControlsParts) {
	if (view.getState().waveformThemes.length === 0) return [zoomOut, zoomIn];

	return [waveformTheme, zoomOut, zoomIn];
}

function renderZoomButton(icons: PlayerIcons, icon: 'zoomIn' | 'zoomOut') {
	return renderSonicButton({
		className: 'pzm-button-pill',
		icons: [cloneIcon(icons, icon)],
	});
}

function renderZoomPair({ icons, labels, view }: PlayerContext, signal: AbortSignal): ZoomPair {
	const zoomOut = renderZoomButton(icons, 'zoomOut');
	const zoomIn = renderZoomButton(icons, 'zoomIn');
	const steps = [
		{ button: zoomOut, label: labels.zoomOut, step: -1 },
		{ button: zoomIn, label: labels.zoomIn, step: 1 },
	] as const;

	for (const { button, label, step } of steps) {
		button.setAttribute('aria-label', label);
		button.addEventListener(
			'click',
			() => {
				view.getState().zoomPanel(step);
			},
			{ signal },
		);
	}

	bind(
		view,
		(state) => state.panelPxPerSecond,
		(pxPerSecond) => {
			for (const { button, step } of steps) {
				// Soft rather than `disabled`, since the press that reaches the last level would drop focus to the page
				button.softDisabled = stepPanelZoom(pxPerSecond, step) === pxPerSecond;
			}
		},
		signal,
	);

	return { zoomIn, zoomOut };
}
