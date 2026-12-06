import type { PlayerStore } from '@xsynaptic/plazmoid-core';
import type { SonicButton } from '@xsynaptic/sonic-ui';

import type { PlayerContext } from '#elements/player-context.ts';

import { playerContext } from '#elements/player-context.ts';
import { PlayerElement } from '#elements/player-element.ts';
import { onSurfaceHeld, regionSurface } from '#elements/track-menu.ts';
import { anySignal } from '#lib/any-signal.ts';
import { bindButton } from '#lib/bind-button.ts';
import { template } from '#lib/render.ts';
import { supersede } from '#lib/supersede.ts';

interface HeaderRegion {
	actions: HTMLElement;
	context: PlayerContext;
	element: HTMLElement;
}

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

		if (!context.queueHeader) {
			const { clear, shuffle } = renderStockPair(context, signal);

			actions.replaceChildren(shuffle, clear);
			return;
		}

		bindQueueHeader({ actions, context, element: this }, signal);
	}
}

// Drawn in a microtask, so the placements one overlay layout makes in a task draw the header once
function bindQueueHeader(region: HeaderRegion, signal: AbortSignal): void {
	const drawn = supersede(signal);
	let isScheduled = false;

	const draw = (): void => {
		isScheduled = false;
		if (signal.aborted) return;

		drawQueueHeader(region, drawn.next());
	};
	const schedule = (): void => {
		if (isScheduled) return;

		isScheduled = true;
		queueMicrotask(draw);
	};

	schedule();
	onSurfaceHeld(region.element, schedule, signal);
}

function drawQueueHeader(
	{ actions, context, element }: HeaderRegion,
	drawnSignal: AbortSignal,
): void {
	const { queueHeader, root, store } = context;
	if (!queueHeader) return;

	const { container, signals } = regionSurface(element, root);
	const signal = anySignal([drawnSignal, ...signals]);
	// Bound until the header ends rather than by where the site puts them, so one moved into a menu built later still works
	const stock = renderStockPair(context, signal);
	let nodes: ReadonlyArray<Node>;

	try {
		nodes = queueHeader({ ...stock, container, signal, store });
	} catch (error) {
		reportError(error);
		nodes = [stock.shuffle, stock.clear];
	}

	actions.replaceChildren(...nodes);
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
