import type { CuePoint, PlayerPress, PlayerStoreApi, QueuedTrack } from '@xsynaptic/plazmoid-core';

import type { PlayerRoot } from '#elements/player-root.ts';
import type {
	PanelControlsParts,
	PlayerIcons,
	PlayerLabels,
	QueueHeaderParts,
	TrackMenuOrigin,
	TrackMenuRequest,
} from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { definePlayerElements } from '#elements/define.ts';

export interface PlayerOptions {
	formatClock?: (seconds: number) => string;
	icons: PlayerIcons;
	isArtworkEnabled?: boolean;
	isOverlayEnabled?: boolean;
	isOverlayPanelScreen?: boolean;
	isPanelEnabled?: boolean;
	isProgressStripScreen?: boolean;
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
	renderTrackMetadata?: (track: QueuedTrack, origin: TrackMenuOrigin) => Node | string | undefined;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

export function createPlayer(options: PlayerOptions): PlayerRoot {
	definePlayerElements();

	const root = Object.assign(document.createElement('pzm-root'), options);

	root.append(document.createElement('pzm-bar'));

	return root;
}
