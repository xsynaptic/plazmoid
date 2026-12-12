import type { CuePoint, PlayerPress, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';

import { guarded } from '@xsynaptic/plazmoid-core';
import { formatClock } from '@xsynaptic/plazmoid-ui';

import type { PlayerRoot } from '#elements/player-root.ts';
import type { OpenTrackMenu } from '#elements/track-menu.ts';
import type { RenderMetadata } from '#lib/metadata-cell.ts';
import type {
	PanelControlsParts,
	PlayerIcons,
	PlayerLabels,
	QueueHeaderParts,
	TrackMenuOrigin,
} from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { trackMenuOpener } from '#elements/track-menu.ts';
import { guardedRender } from '#lib/metadata-cell.ts';

export interface PlayerContext extends ShapeOptions {
	formatClock: (seconds: number) => string;
	icons: PlayerIcons;
	labels: PlayerLabels;
	openTrackMenu: OpenTrackMenu | undefined;
	panelControls: ((parts: PanelControlsParts) => ReadonlyArray<Node>) | undefined;
	queueHeader: ((parts: QueueHeaderParts) => ReadonlyArray<Node>) | undefined;
	renderCueMetadata: RenderMetadata<[CuePoint, QueuedTrack]> | undefined;
	renderTrackMetadata: RenderMetadata<[QueuedTrack, TrackMenuOrigin]> | undefined;
	report: (press: PlayerPress | undefined) => void;
	root: PlayerRoot;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

interface ShapeOptions {
	isArtworkEnabled: boolean;
	isOverlayEnabled: boolean;
	isOverlayPanelScreen: boolean;
	isPanelEnabled: boolean;
	isProgressStripScreen: boolean;
	isScopeEnabled: boolean;
}

export function controlOrigin(element: Element): 'bar' | 'overlay' {
	return element.closest('pzm-overlay') ? 'overlay' : 'bar';
}

function guardedClock(
	format: ((seconds: number) => string) | undefined,
): (seconds: number) => string {
	if (!format) return formatClock;

	return (seconds) => {
		try {
			return format(seconds);
		} catch (error) {
			reportError(error);
			return formatClock(seconds);
		}
	};
}

function shapeOptions(root: PlayerRoot): ShapeOptions {
	return {
		isArtworkEnabled: root.isArtworkEnabled ?? true,
		isOverlayEnabled: root.isOverlayEnabled ?? true,
		isOverlayPanelScreen: root.isOverlayPanelScreen ?? false,
		isPanelEnabled: root.isPanelEnabled ?? true,
		isProgressStripScreen: root.isProgressStripScreen ?? false,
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
		formatClock: guardedClock(root.formatClock),
		icons: root.icons,
		...shapeOptions(root),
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
