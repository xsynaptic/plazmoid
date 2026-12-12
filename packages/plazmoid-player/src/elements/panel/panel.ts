import { bind } from '@xsynaptic/plazmoid-core';
import { PzmBaseElement, template } from '@xsynaptic/plazmoid-ui/element';

import type { ViewStore } from '#view/view-store.ts';

import { panelSurfaceModule } from '#elements/panel/panel-module.ts';
import { playerContext } from '#elements/player-context.ts';
import { openModule } from '#lib/lazy-module.ts';
import { supersede } from '#lib/supersede.ts';

const renderPanel = template('<div aria-hidden="true" class="pzm-panel"></div>', HTMLDivElement);

export class PlayerPanel extends PzmBaseElement {
	protected connect(signal: AbortSignal): void {
		const context = playerContext(this);
		const isInBar = this.closest('pzm-overlay-content') === null;
		const isShown = isInBar ? isShownInBar : isPanelOpen;
		const opened = supersede(signal);

		const close = (): void => {
			opened.cancel();
			this.replaceChildren();
		};

		signal.addEventListener('abort', close, { once: true });
		bind(
			context.view,
			isShown,
			(isOpen) => {
				close();
				if (!isOpen) return;

				const panel = renderPanel();

				panel.classList.toggle('pzm-bar-panel', isInBar);
				panel.classList.toggle('pzm-screen', !isInBar && context.isOverlayPanelScreen);
				const panelSignal = opened.next();

				this.append(panel);
				void openModule(panelSurfaceModule, {
					onFailure: () => {
						context.view.getState().setPanelOpen(false);
					},
					onOpen: (connectPanelSurface) => {
						connectPanelSurface(panel, context, panelSignal);
					},
					signal: panelSignal,
				});
			},
			signal,
		);
	}
}

function isPanelOpen(view: ViewStore): boolean {
	return view.isPanelOpen;
}

function isShownInBar(view: ViewStore): boolean {
	return view.isPanelOpen && !view.isOverlayOpen;
}
