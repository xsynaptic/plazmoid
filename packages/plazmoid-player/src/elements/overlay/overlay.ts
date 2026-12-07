import type { PlayerStore } from '@xsynaptic/plazmoid-core';

import type { ViewStore } from '#view/view-store.ts';

import { bindPlayer } from '#elements/bind-player.ts';
import { playerContext } from '#elements/player-context.ts';
import { PlayerElement } from '#elements/player-element.ts';
import { holdMenuSurface } from '#elements/track-menu.ts';
import { bindDialogPhase } from '#lib/dialog-phase.ts';
import { template } from '#lib/render.ts';
import { supersede } from '#lib/supersede.ts';

const renderDialog = template('<dialog class="pzm-overlay"></dialog>', HTMLDialogElement);

export class PlayerOverlay extends PlayerElement {
	readonly #dialog = renderDialog();

	protected connect(signal: AbortSignal): void {
		const context = playerContext(this);
		const { labels, view } = context;
		const dialog = this.#dialog;
		const shown = supersede(signal);
		const phase = bindDialogPhase(
			dialog,
			{
				onClosed: () => {
					shown.cancel();
					dialog.replaceChildren();
				},
				onDismissed: () => {
					view.getState().setOverlayOpen(false);
				},
				onRequest: () => {
					view.getState().setOverlayOpen(false);
				},
			},
			signal,
		);

		this.appendOnce(dialog);
		dialog.setAttribute('aria-label', labels.nowPlaying);
		bindPlayer(
			context,
			isOverlayShown,
			(isShown) => {
				if (!isShown) {
					shown.cancel();
					phase.slide();
					return;
				}

				phase.show();
				holdMenuSurface(dialog, shown.next());
				dialog.append(document.createElement('pzm-overlay-content'));
			},
			signal,
		);
	}
}

// A host may hide an empty bar, which would hide the modal and leave the page inert
function isOverlayShown(state: PlayerStore, view: ViewStore): boolean {
	return view.isOverlayOpen && state.queue.length > 0;
}
