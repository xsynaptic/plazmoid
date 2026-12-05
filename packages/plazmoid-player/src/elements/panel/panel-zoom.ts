import type { SonicButton } from '@xsynaptic/sonic-ui';

import { bind } from '@xsynaptic/plazmoid-core';

import type { PlayerIcons } from '#types.ts';

import { playerContext } from '#elements/player-context.ts';
import { PlayerElement } from '#elements/player-element.ts';
import { cloneIcon } from '#lib/icons.ts';
import { template } from '#lib/render.ts';
import { renderSonicButton } from '#lib/sonic-button.ts';
import { stepPanelZoom } from '#view/zoom-levels.ts';

interface ZoomParts {
	control: HTMLDivElement;
	zoomIn: SonicButton;
	zoomOut: SonicButton;
}

const renderControl = template('<div class="pzm-panel-zoom"></div>', HTMLDivElement);

export class PlayerPanelZoom extends PlayerElement {
	#parts: undefined | ZoomParts;

	protected connect(signal: AbortSignal): void {
		const { icons, labels, view } = playerContext(this);

		if (!this.#parts) this.#parts = renderZoomParts(icons);

		const { control, zoomIn, zoomOut } = this.#parts;
		const steps = [
			{ button: zoomOut, label: labels.zoomOut, step: -1 },
			{ button: zoomIn, label: labels.zoomIn, step: 1 },
		] as const;

		this.appendOnce(control);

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
	}
}

function renderZoomButton(icons: PlayerIcons, icon: 'zoomIn' | 'zoomOut') {
	return renderSonicButton({
		className: 'pzm-button-pill',
		icons: [cloneIcon(icons, icon)],
	});
}

function renderZoomParts(icons: PlayerIcons): ZoomParts {
	const control = renderControl();
	const zoomOut = renderZoomButton(icons, 'zoomOut');
	const zoomIn = renderZoomButton(icons, 'zoomIn');

	control.append(zoomOut, zoomIn);

	return { control, zoomIn, zoomOut };
}
