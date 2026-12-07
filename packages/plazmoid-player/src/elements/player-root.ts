import type {
	CuePoint,
	PlayerPress,
	PlayerStatus,
	PlayerStore,
	PlayerStoreApi,
	QueuedTrack,
} from '@xsynaptic/plazmoid-core';

import {
	audibleVolume,
	bind,
	guarded,
	isAwaitingPlayback,
	isDetailPending,
	togglePress,
} from '@xsynaptic/plazmoid-core';

import type { RenderMetadata } from '#lib/metadata-cell.ts';
import type {
	PanelControlsParts,
	PlayerIcons,
	PlayerLabels,
	QueueHeaderParts,
	TrackMenuRequest,
} from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { PlayerElement } from '#elements/player-element.ts';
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

const waveformSurfaces = 'sonic-waveform, sonic-wavestrip';

export class PlayerRoot extends PlayerElement {
	get icons(): PlayerIcons | undefined {
		return this.#icons;
	}

	set icons(icons: PlayerIcons | undefined) {
		this.#icons = icons;
	}

	get isArtworkEnabled(): boolean {
		return this.#isArtworkEnabled;
	}

	set isArtworkEnabled(isArtworkEnabled: boolean) {
		this.#isArtworkEnabled = isArtworkEnabled;
	}

	get isOverlayEnabled(): boolean {
		return this.#isOverlayEnabled;
	}

	set isOverlayEnabled(isOverlayEnabled: boolean) {
		this.#isOverlayEnabled = isOverlayEnabled;
	}

	get isPanelEnabled(): boolean {
		return this.#isPanelEnabled;
	}

	set isPanelEnabled(isPanelEnabled: boolean) {
		this.#isPanelEnabled = isPanelEnabled;
	}

	get isScopeEnabled(): boolean {
		return this.#isScopeEnabled;
	}

	set isScopeEnabled(isScopeEnabled: boolean) {
		this.#isScopeEnabled = isScopeEnabled;
	}

	get isWaveformTransportEnabled(): boolean {
		return this.#isWaveformTransportEnabled;
	}

	set isWaveformTransportEnabled(isWaveformTransportEnabled: boolean) {
		this.#isWaveformTransportEnabled = isWaveformTransportEnabled;
	}

	get labels(): PlayerLabels | undefined {
		return this.#labels;
	}

	set labels(labels: PlayerLabels | undefined) {
		this.#labels = labels;
	}

	get onPress(): ((press: PlayerPress) => void) | undefined {
		return this.#onPress;
	}
	set onPress(onPress: ((press: PlayerPress) => void) | undefined) {
		this.#onPress = onPress;
	}

	get onTrackMenu(): ((request: TrackMenuRequest) => void) | undefined {
		return this.#onTrackMenu;
	}

	set onTrackMenu(onTrackMenu: ((request: TrackMenuRequest) => void) | undefined) {
		this.#onTrackMenu = onTrackMenu;
	}

	get panelControls(): ((parts: PanelControlsParts) => ReadonlyArray<Node>) | undefined {
		return this.#panelControls;
	}

	set panelControls(
		panelControls: ((parts: PanelControlsParts) => ReadonlyArray<Node>) | undefined,
	) {
		this.#panelControls = panelControls;
	}

	get queueHeader(): ((parts: QueueHeaderParts) => ReadonlyArray<Node>) | undefined {
		return this.#queueHeader;
	}

	set queueHeader(queueHeader: ((parts: QueueHeaderParts) => ReadonlyArray<Node>) | undefined) {
		this.#queueHeader = queueHeader;
	}

	get renderCueMetadata(): RenderMetadata<[CuePoint, QueuedTrack]> | undefined {
		return this.#renderCueMetadata;
	}

	set renderCueMetadata(renderCueMetadata: RenderMetadata<[CuePoint, QueuedTrack]> | undefined) {
		this.#renderCueMetadata = renderCueMetadata;
	}

	get renderTrackMetadata(): RenderMetadata<[QueuedTrack]> | undefined {
		return this.#renderTrackMetadata;
	}

	set renderTrackMetadata(renderTrackMetadata: RenderMetadata<[QueuedTrack]> | undefined) {
		this.#renderTrackMetadata = renderTrackMetadata;
	}

	get store(): PlayerStoreApi | undefined {
		return this.#store;
	}

	set store(store: PlayerStoreApi | undefined) {
		this.#store = store;
	}

	get view(): undefined | ViewStoreApi {
		return this.#view;
	}

	set view(view: undefined | ViewStoreApi) {
		this.#view = view;
	}

	#icons: PlayerIcons | undefined;

	#isArtworkEnabled = true;

	#isOverlayEnabled = true;
	#isPanelEnabled = true;
	#isScopeEnabled = false;
	#isWaveformTransportEnabled = true;

	#labels: PlayerLabels | undefined;

	#onPress: ((press: PlayerPress) => void) | undefined;

	#onTrackMenu: ((request: TrackMenuRequest) => void) | undefined;

	#panelControls: ((parts: PanelControlsParts) => ReadonlyArray<Node>) | undefined;

	#queueHeader: ((parts: QueueHeaderParts) => ReadonlyArray<Node>) | undefined;

	#renderCueMetadata: RenderMetadata<[CuePoint, QueuedTrack]> | undefined;

	#renderTrackMetadata: RenderMetadata<[QueuedTrack]> | undefined;

	#store: PlayerStoreApi | undefined;

	#view: undefined | ViewStoreApi;

	protected connect(signal: AbortSignal): void {
		this.upgradeProperty('icons');
		this.upgradeProperty('isArtworkEnabled');
		this.upgradeProperty('isOverlayEnabled');
		this.upgradeProperty('isPanelEnabled');
		this.upgradeProperty('isScopeEnabled');
		this.upgradeProperty('isWaveformTransportEnabled');
		this.upgradeProperty('labels');
		this.upgradeProperty('onPress');
		this.upgradeProperty('onTrackMenu');
		this.upgradeProperty('panelControls');
		this.upgradeProperty('queueHeader');
		this.upgradeProperty('renderCueMetadata');
		this.upgradeProperty('renderTrackMetadata');
		this.upgradeProperty('store');
		this.upgradeProperty('view');

		const store = this.#store;
		if (!store) throw new Error('<pzm-root> connected without a store');

		const view = this.#view;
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
			this.#onPress?.(press);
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
				if (pointerType !== 'mouse' || !this.#isWaveformTransportEnabled) return;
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
