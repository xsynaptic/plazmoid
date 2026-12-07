import type { CuePoint, PlayerPress, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';

import type { PlayerRoot } from '#elements/player-root.ts';
import type {
	PanelControlsParts,
	PlayerIcons,
	PlayerLabels,
	QueueHeaderParts,
	TrackMenuRequest,
} from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { definePlayerElements } from '#elements/define.ts';

export interface PlayerOptions {
	icons: PlayerIcons;
	isArtworkEnabled?: boolean;
	isOverlayEnabled?: boolean;
	isPanelEnabled?: boolean;
	isScopeEnabled?: boolean;
	isWaveformTransportEnabled?: boolean;
	labels: PlayerLabels;
	onPress?: (press: PlayerPress) => void;
	onTrackMenu?: (request: TrackMenuRequest) => void;
	panelControls?: (parts: PanelControlsParts) => ReadonlyArray<Node>;
	// Called again for each surface the header lands in, so it returns fresh nodes
	queueHeader?: (parts: QueueHeaderParts) => ReadonlyArray<Node>;
	// Non-interactive phrasing content, since the cell sits inside the row's button
	renderCueMetadata?: (cue: CuePoint, track: QueuedTrack) => Node | string | undefined;
	renderTrackMetadata?: (track: QueuedTrack) => Node | string | undefined;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

export function createPlayer({
	icons,
	isArtworkEnabled,
	isOverlayEnabled,
	isPanelEnabled,
	isScopeEnabled,
	isWaveformTransportEnabled,
	labels,
	onPress,
	onTrackMenu,
	panelControls,
	queueHeader,
	renderCueMetadata,
	renderTrackMetadata,
	store,
	view,
}: PlayerOptions): PlayerRoot {
	definePlayerElements();

	const root = document.createElement('pzm-root');

	root.icons = icons;
	root.labels = labels;
	root.store = store;
	root.view = view;
	root.onPress = onPress;
	root.onTrackMenu = onTrackMenu;
	root.panelControls = panelControls;
	root.queueHeader = queueHeader;
	root.renderCueMetadata = renderCueMetadata;
	root.renderTrackMetadata = renderTrackMetadata;
	if (isArtworkEnabled !== undefined) root.isArtworkEnabled = isArtworkEnabled;
	if (isOverlayEnabled !== undefined) root.isOverlayEnabled = isOverlayEnabled;
	if (isPanelEnabled !== undefined) root.isPanelEnabled = isPanelEnabled;
	if (isScopeEnabled !== undefined) root.isScopeEnabled = isScopeEnabled;
	if (isWaveformTransportEnabled !== undefined) {
		root.isWaveformTransportEnabled = isWaveformTransportEnabled;
	}
	root.append(document.createElement('pzm-bar'));

	return root;
}
