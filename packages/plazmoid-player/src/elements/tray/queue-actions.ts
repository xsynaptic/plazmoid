import type { PlayerStore } from '@xsynaptic/plazmoid-core';
import type { SonicButton } from '@xsynaptic/sonic-ui';

import type { PlayerContext } from '#elements/player-context.ts';

import { playerContext } from '#elements/player-context.ts';
import { PlayerElement } from '#elements/player-element.ts';
import { bindRegion } from '#elements/region.ts';
import { bindButton } from '#lib/bind-button.ts';
import { template } from '#lib/render.ts';

interface StockPair {
	clear: SonicButton;
	shuffle: SonicButton;
}

const renderActions = template('<div class="pzm-queue-actions"></div>', HTMLDivElement);

export class PlayerQueueActions extends PlayerElement {
	readonly #actions = renderActions();

	protected connect(signal: AbortSignal): void {
		const context = playerContext(this);
		const actions = this.#actions;

		this.appendOnce(actions);

		const { queueHeader, root, store } = context;

		if (!queueHeader) {
			const { clear, shuffle } = renderStockPair(context, signal);

			actions.replaceChildren(shuffle, clear);
			return;
		}

		bindRegion(
			{
				draw: ({ container, signal: drawnSignal }) => {
					const stock = renderStockPair(context, drawnSignal);

					return {
						fallback: [stock.shuffle, stock.clear],
						nodes: () => queueHeader({ ...stock, container, signal: drawnSignal, store }),
					};
				},
				element: this,
				root,
				target: actions,
			},
			signal,
		);
	}
}

function isShuffling(state: PlayerStore): boolean {
	return state.isShuffling;
}

function renderAction(label: string): SonicButton {
	const button = document.createElement('sonic-button');
	const text = document.createElement('span');

	button.className = 'pzm-button-pill pzm-tray-action';
	text.textContent = label;
	button.append(text);

	return button;
}

function renderStockPair({ labels, report, store }: PlayerContext, signal: AbortSignal): StockPair {
	const shuffle = renderAction(labels.shuffle);
	const clear = renderAction(labels.clearQueue);

	shuffle.latching = true;
	bindButton(
		{
			apply: (isOn) => {
				shuffle.pressed = isOn;
			},
			button: shuffle,
			press: (state) => {
				state.toggleShuffle();
				report({ action: 'shuffle', isShuffling: store.getState().isShuffling, origin: 'tray' });
			},
			select: isShuffling,
			store,
		},
		signal,
	);
	clear.addEventListener(
		'click',
		() => {
			const trackCount = store.getState().queue.length;

			store.getState().clearQueue();
			report({ action: 'clear', origin: 'tray', trackCount });
		},
		{ signal },
	);

	return { clear, shuffle };
}
