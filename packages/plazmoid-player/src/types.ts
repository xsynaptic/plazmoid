export type IconName = keyof PlayerIcons;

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
	unmute: string;
	unplayable: string;
	volume: string;
	waveformPanel: string;
	waveformSeek: string;
	zoomIn: string;
	zoomOut: string;
}

export type PlayerTimeMode = 'elapsed' | 'remaining';
