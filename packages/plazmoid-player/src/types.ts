import type { PlayerStoreApi, PressOrigin } from '@xsynaptic/plazmoid-core';

import type { ViewStoreApi } from '#view/view-store.ts';

export type IconName = keyof PlayerIcons;

export interface PanelControlsParts {
	container: HTMLElement;
	signal: AbortSignal;
	// Passed rather than captured, since a host's hooks can arrive before the stores exist
	view: ViewStoreApi;
	waveformTheme: HTMLElement;
	zoomIn: HTMLElement;
	zoomOut: HTMLElement;
}

// Structurally the `body` and `viewBox` of Iconify's `iconToSVG()` result, so one passes in as it is
export interface PlayerIcon {
	body: string;
	viewBox: readonly [x: number, y: number, width: number, height: number];
}

export interface PlayerIcons {
	alert: PlayerIcon;
	close: PlayerIcon;
	dragHandle: PlayerIcon;
	expand: PlayerIcon;
	more: PlayerIcon;
	next: PlayerIcon;
	pause: PlayerIcon;
	play: PlayerIcon;
	playing: PlayerIcon;
	previous: PlayerIcon;
	queue: PlayerIcon;
	seekBack: PlayerIcon;
	seekForward: PlayerIcon;
	tracklist: PlayerIcon;
	volume: PlayerIcon;
	volumeLow: PlayerIcon;
	volumeMedium: PlayerIcon;
	volumeMuted: PlayerIcon;
	waveform: PlayerIcon;
	waveformTheme: PlayerIcon;
	zoomIn: PlayerIcon;
	zoomOut: PlayerIcon;
}

export interface PlayerLabels {
	capped: string;
	clearQueue: string;
	close: string;
	empty: string;
	error: string;
	expand: string;
	lists: string;
	loading: string;
	// Carries `{position}` and `{total}`, filled in as a row lands
	moved: string;
	mute: string;
	next: string;
	nowPlaying: string;
	pause: string;
	play: string;
	previous: string;
	queue: string;
	removeFromQueue: string;
	reorder: string;
	scope: string;
	seek: string;
	seekBack: string;
	seekForward: string;
	// Carries `{current}` and `{duration}`, spoken by the time slider as the position moves
	seekPosition: string;
	shuffle: string;
	timestampsPartial: string;
	toggleTimeMode: string;
	tracklist: string;
	// Carries `{title}`, the title of the track its button acts on
	trackMenu: string;
	trackMenuEmpty: string;
	unmute: string;
	unplayable: string;
	volume: string;
	waveformPanel: string;
	waveformSeek: string;
	waveformTheme: string;
	zoomIn: string;
	zoomOut: string;
}

export type PlayerTimeMode = 'elapsed' | 'remaining';

export interface QueueHeaderParts {
	clear: HTMLElement;
	container: HTMLElement;
	shuffle: HTMLElement;
	// Ends with the surface the header sits in, and when the header is drawn again for a new one
	signal: AbortSignal;
	// Passed rather than captured, since a host's hooks can arrive before the stores exist
	store: PlayerStoreApi;
}

export type TrackMenuOrigin = Extract<PressOrigin, 'bar' | 'overlay' | 'tray'>;

export interface TrackMenuRequest {
	anchor: HTMLElement;
	container: HTMLElement;
	origin: TrackMenuOrigin;
	signal: AbortSignal;
	trackId: string;
}

export interface WaveformTheme {
	label: string;
	name: string;
}
