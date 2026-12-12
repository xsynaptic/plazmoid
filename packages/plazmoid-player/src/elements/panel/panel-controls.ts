import type { PzmButton } from '@xsynaptic/plazmoid-ui';

import { bind } from '@xsynaptic/plazmoid-core';
import { PzmWaveform } from '@xsynaptic/plazmoid-ui';
import { appendOnce, PzmBaseElement, requireChild, template } from '@xsynaptic/plazmoid-ui/element';

import type { PlayerContext } from '#elements/player-context.ts';
import type { PanelControlsParts, PlayerIcons } from '#types.ts';

import { renderWaveformThemeSwitcher } from '#elements/panel/waveform-theme-switcher.ts';
import { playerContext } from '#elements/player-context.ts';
import { bindRegion } from '#elements/region.ts';
import { cloneIcon } from '#lib/icons.ts';
import { renderPzmButton } from '#lib/pzm-button.ts';

interface ZoomPair {
	zoomIn: PzmButton;
	zoomOut: PzmButton;
}

const renderControls = template('<div class="pzm-panel-controls"></div>', HTMLDivElement);

export class PlayerPanelControls extends PzmBaseElement {
	readonly #controls = renderControls();

	protected connect(signal: AbortSignal): void {
		const context = playerContext(this);
		const { root, view } = context;
		const panelControls = context.panelControls ?? stockPanelControls;
		const controls = this.#controls;

		appendOnce(this, controls);
		bindRegion(
			{
				draw: ({ container, signal: drawnSignal }) => {
					const parts: PanelControlsParts = {
						...renderZoomPair(context, panelWaveform(this), drawnSignal),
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

function panelWaveform(element: HTMLElement): PzmWaveform {
	const panel = element.closest<HTMLElement>('.pzm-panel');
	if (!panel) throw new Error('<pzm-panel-controls> belongs inside a panel');

	return requireChild(panel, 'pzm-waveform', PzmWaveform);
}

function stockPanelControls({ view, waveformTheme, zoomIn, zoomOut }: PanelControlsParts) {
	if (view.getState().waveformThemes.length === 0) return [zoomOut, zoomIn];

	return [waveformTheme, zoomOut, zoomIn];
}

function renderZoomButton(icons: PlayerIcons, icon: 'zoomIn' | 'zoomOut') {
	return renderPzmButton({
		className: 'pzm-button-pill',
		icons: [cloneIcon(icons, icon)],
	});
}

function renderZoomPair(
	{ icons, labels, view }: PlayerContext,
	waveform: PzmWaveform,
	signal: AbortSignal,
): ZoomPair {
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
				waveform.stepZoom(step);
			},
			{ signal },
		);
	}

	// `bindPlayback` subscribed first, so the waveform already has the new zoom when this asks it
	bind(
		view,
		(state) => state.panelPxPerSecond,
		() => {
			for (const { button, step } of steps) {
				// Soft rather than `disabled`, since the press that reaches the last level would drop focus to the page
				button.softDisabled = !waveform.canStepZoom(step);
			}
		},
		signal,
	);

	return { zoomIn, zoomOut };
}
