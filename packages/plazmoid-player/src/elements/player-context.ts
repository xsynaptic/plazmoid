import type { CuePoint, PlayerPress, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';

import { guarded } from '@xsynaptic/plazmoid-core';

import type { PlayerRoot } from '#elements/player-root.ts';
import type { OpenTrackMenu } from '#elements/track-menu.ts';
import type { RenderMetadata } from '#lib/metadata-cell.ts';
import type { PanelControlsParts, PlayerIcons, PlayerLabels, QueueHeaderParts } from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { trackMenuOpener } from '#elements/track-menu.ts';
import { guardedRender } from '#lib/metadata-cell.ts';

export interface PlayerContext extends EnabledParts {
	icons: PlayerIcons;
	labels: PlayerLabels;
	openTrackMenu: OpenTrackMenu | undefined;
	panelControls: ((parts: PanelControlsParts) => ReadonlyArray<Node>) | undefined;
	queueHeader: ((parts: QueueHeaderParts) => ReadonlyArray<Node>) | undefined;
	renderCueMetadata: RenderMetadata<[CuePoint, QueuedTrack]> | undefined;
	renderTrackMetadata: RenderMetadata<[QueuedTrack]> | undefined;
	report: (press: PlayerPress | undefined) => void;
	root: PlayerRoot;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

interface EnabledParts {
	isArtworkEnabled: boolean;
	isOverlayEnabled: boolean;
	isPanelEnabled: boolean;
	isScopeEnabled: boolean;
}

export function controlOrigin(element: Element): 'bar' | 'overlay' {
	return element.closest('pzm-overlay') ? 'overlay' : 'bar';
}

function enabledParts(root: PlayerRoot): EnabledParts {
	return {
		isArtworkEnabled: root.isArtworkEnabled ?? true,
		isOverlayEnabled: root.isOverlayEnabled ?? true,
		isPanelEnabled: root.isPanelEnabled ?? true,
		isScopeEnabled: root.isScopeEnabled ?? false,
	};
}

export function playbackStore({ store }: PlayerContext): PlayerStoreApi {
	return store;
}

// Thrown rather than skipped, so a tag placed outside a root fails where it was placed
export function playerContext(element: Element): PlayerContext {
	const root = element.closest('pzm-root');

	if (!root?.store || !root.view || !root.labels || !root.icons) {
		throw new Error(
			`<${element.localName}> sits outside a <pzm-root> holding a store, a view store, labels and icons`,
		);
	}

	const report = guarded((press: PlayerPress | undefined) => {
		if (press) root.onPress?.(press);
	});

	return {
		icons: root.icons,
		...enabledParts(root),
		labels: root.labels,
		openTrackMenu: trackMenuOpener(root),
		panelControls: root.panelControls,
		queueHeader: root.queueHeader,
		renderCueMetadata: guardedRender(root.renderCueMetadata),
		renderTrackMetadata: guardedRender(root.renderTrackMetadata),
		report,
		root,
		store: root.store,
		view: root.view,
	};
}

export function viewStore({ view }: PlayerContext): ViewStoreApi {
	return view;
}
