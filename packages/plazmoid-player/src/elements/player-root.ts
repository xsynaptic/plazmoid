import type {
	PlayerPress,
	PlayerStatus,
	PlayerStore,
	PlayerStoreApi,
} from '@xsynaptic/plazmoid-core';

import {
	audibleVolume,
	bind,
	guarded,
	isAwaitingPlayback,
	isDetailPending,
	togglePress,
} from '@xsynaptic/plazmoid-core';
import { PzmBaseElement } from '@xsynaptic/plazmoid-ui/element';

import type { PlayerOptions } from '#elements/create-player.ts';
import type { ShapeOption } from '#elements/shape-parts.ts';

import { bindTrackMenus } from '#elements/track-menu.ts';

interface RootView {
	isEmpty: boolean;
	isMuted: boolean;
	isPaused: boolean;
	isPending: boolean;
	isWaiting: boolean;
	status: PlayerStatus;
}

// Declared beside the class, so the one tag a host holds by its properties is typed in a host too
declare global {
	interface HTMLElementTagNameMap {
		'pzm-root': PlayerRoot;
	}
}

const rootAttributes = {
	isEmpty: 'data-empty',
	isMuted: 'data-muted',
	isPaused: 'data-paused',
	isPending: 'data-pending',
	isWaiting: 'data-waiting',
} as const satisfies Record<Exclude<keyof RootView, 'status'>, `data-${string}`>;

const waveformSurfaces = 'pzm-waveform, pzm-wavestrip';

// No initializers: a class field would wipe a property a host set before the tag was defined
export class PlayerRoot extends PzmBaseElement {
	declare formatClock: PlayerOptions['formatClock'];
	declare icons: PlayerOptions['icons'] | undefined;
	declare isWaveformTransportEnabled: PlayerOptions['isWaveformTransportEnabled'];
	declare labels: PlayerOptions['labels'] | undefined;
	declare onPress: PlayerOptions['onPress'];
	declare onTrackMenu: PlayerOptions['onTrackMenu'];
	declare panelControls: PlayerOptions['panelControls'];
	declare queueHeader: PlayerOptions['queueHeader'];
	declare renderCueMetadata: PlayerOptions['renderCueMetadata'];
	declare renderTrackMetadata: PlayerOptions['renderTrackMetadata'];
	declare store: PlayerOptions['store'] | undefined;
	declare view: PlayerOptions['view'] | undefined;

	get isArtworkEnabled(): PlayerOptions['isArtworkEnabled'] {
		return this.#shape.isArtworkEnabled;
	}

	set isArtworkEnabled(isEnabled: PlayerOptions['isArtworkEnabled']) {
		this.#setShape('isArtworkEnabled', isEnabled);
	}

	get isOverlayEnabled(): PlayerOptions['isOverlayEnabled'] {
		return this.#shape.isOverlayEnabled;
	}

	set isOverlayEnabled(isEnabled: PlayerOptions['isOverlayEnabled']) {
		this.#setShape('isOverlayEnabled', isEnabled);
	}

	get isOverlayPanelScreen(): PlayerOptions['isOverlayPanelScreen'] {
		return this.#shape.isOverlayPanelScreen;
	}

	set isOverlayPanelScreen(isScreen: PlayerOptions['isOverlayPanelScreen']) {
		this.#setShape('isOverlayPanelScreen', isScreen);
	}

	get isPanelEnabled(): PlayerOptions['isPanelEnabled'] {
		return this.#shape.isPanelEnabled;
	}

	set isPanelEnabled(isEnabled: PlayerOptions['isPanelEnabled']) {
		this.#setShape('isPanelEnabled', isEnabled);
	}

	get isProgressStripScreen(): PlayerOptions['isProgressStripScreen'] {
		return this.#shape.isProgressStripScreen;
	}

	set isProgressStripScreen(isScreen: PlayerOptions['isProgressStripScreen']) {
		this.#setShape('isProgressStripScreen', isScreen);
	}

	get isScopeEnabled(): PlayerOptions['isScopeEnabled'] {
		return this.#shape.isScopeEnabled;
	}

	set isScopeEnabled(isEnabled: PlayerOptions['isScopeEnabled']) {
		this.#setShape('isScopeEnabled', isEnabled);
	}

	#shape: Record<ShapeOption, boolean | undefined> = {
		isArtworkEnabled: undefined,
		isOverlayEnabled: undefined,
		isOverlayPanelScreen: undefined,
		isPanelEnabled: undefined,
		isProgressStripScreen: undefined,
		isScopeEnabled: undefined,
	};

	override connectedCallback(): void {
		this.upgradeProperties(
			'isArtworkEnabled',
			'isOverlayEnabled',
			'isOverlayPanelScreen',
			'isPanelEnabled',
			'isProgressStripScreen',
			'isScopeEnabled',
		);
		super.connectedCallback();
	}

	protected connect(signal: AbortSignal): void {
		const { store, view } = this;
		if (!store) throw new Error('<pzm-root> connected without a store');

		if (!view) throw new Error('<pzm-root> connected without a view store');

		bindTrackMenus(this, signal);
		bind(
			store,
			selectRoot,
			(rootView) => {
				applyRoot(this, rootView);
			},
			signal,
		);
		bind(
			view,
			(state) => state.waveformTheme,
			(theme) => {
				applyWaveformTheme(this, theme);
			},
			signal,
		);
		this.#bindWaveformTransport(store, signal);
	}

	#bindWaveformTransport(store: PlayerStoreApi, signal: AbortSignal): void {
		const report = guarded((press: PlayerPress) => {
			this.onPress?.(press);
		});
		let pointerType: string | undefined;

		this.addEventListener(
			'pointerdown',
			(event) => {
				pointerType = event.pointerType;
			},
			{ capture: true, signal },
		);
		this.addEventListener(
			'contextmenu',
			(event) => {
				if (pointerType !== 'mouse' || this.isWaveformTransportEnabled === false) return;
				if (!(event.target instanceof Element) || !event.target.closest(waveformSurfaces)) return;

				const state = store.getState();
				const press = togglePress(state, 'waveform');
				if (!press) return;

				event.preventDefault();
				state.togglePaused();
				report(press);
			},
			{ signal },
		);
	}

	#setShape(option: ShapeOption, value: boolean | undefined): void {
		if (this.#shape[option] === value) return;

		this.#shape[option] = value;
		if (option === 'isOverlayEnabled' && value === false) {
			this.view?.getState().setOverlayOpen(false);
		}

		if (!customElements.get('pzm-bar')) return;

		for (const bar of this.querySelectorAll('pzm-bar')) bar.reshape();
	}
}

function applyRoot(root: HTMLElement, view: RootView): void {
	root.dataset.status = view.status;
	root.toggleAttribute(rootAttributes.isEmpty, view.isEmpty);
	root.toggleAttribute(rootAttributes.isMuted, view.isMuted);
	root.toggleAttribute(rootAttributes.isPaused, view.isPaused);
	root.toggleAttribute(rootAttributes.isPending, view.isPending);
	root.toggleAttribute(rootAttributes.isWaiting, view.isWaiting);
}

function applyWaveformTheme(root: HTMLElement, theme: string | undefined): void {
	if (theme === undefined) {
		delete root.dataset.waveformTheme;

		return;
	}

	root.dataset.waveformTheme = theme;
}

function selectRoot(state: PlayerStore): RootView {
	return {
		isEmpty: state.queue.length === 0,
		isMuted: audibleVolume(state) === 0,
		isPaused: state.isPaused,
		isPending: isDetailPending(state),
		isWaiting: isAwaitingPlayback(state),
		status: state.status,
	};
}
