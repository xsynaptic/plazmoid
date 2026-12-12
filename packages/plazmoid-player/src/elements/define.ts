import { PzmButton, PzmDial, PzmSlider, PzmTicker, PzmWavestrip } from '@xsynaptic/plazmoid-ui';
import { defineOnce } from '@xsynaptic/plazmoid-ui/element';

import type { PlayerButtonPart } from '#elements/button-part.ts';
import type { PlayerTracklist } from '#elements/overlay/tracklist.ts';
import type { PlayerPanelControls } from '#elements/panel/panel-controls.ts';
import type { PlayerQueueActions } from '#elements/tray/queue-actions.ts';
import type { PlayerTray } from '#elements/tray/tray.ts';

import { PlayerArtistLine } from '#elements/artist-line.ts';
import { PlayerArtwork } from '#elements/artwork.ts';
import { PlayerMuteButton } from '#elements/mute-button.ts';
import { PlayerOverlayToggle } from '#elements/overlay-toggle.ts';
import { PlayerOverlayContent } from '#elements/overlay/overlay-content.ts';
import { PlayerOverlay } from '#elements/overlay/overlay.ts';
import { PlayerPanelToggle } from '#elements/panel-toggle.ts';
import { PlayerPanel } from '#elements/panel/panel.ts';
import { PlayerPlayButton } from '#elements/play-button.ts';
import { PlayerBar } from '#elements/player-bar.ts';
import { PlayerRoot } from '#elements/player-root.ts';
import { PlayerProgress } from '#elements/progress.ts';
import { PlayerQueueButton } from '#elements/queue-button.ts';
import { PlayerScope } from '#elements/scope/scope.ts';
import { PlayerScrubReadout } from '#elements/scrub-readout.ts';
import { PlayerSeekButton } from '#elements/seek-button.ts';
import { PlayerStatusRegion } from '#elements/status.ts';
import { PlayerStepButton } from '#elements/step-button.ts';
import { PlayerTimeSlider } from '#elements/time-slider/time-slider.ts';
import { PlayerTime } from '#elements/time.ts';
import { PlayerTitle } from '#elements/title.ts';
import { PlayerTrackMenuButton } from '#elements/track-menu-button.ts';
import { PlayerTrackMetadata } from '#elements/track-metadata.ts';
import { PlayerVolume } from '#elements/volume.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-artist-line': PlayerArtistLine;
		'pzm-artwork': PlayerArtwork;
		'pzm-bar': PlayerBar;
		'pzm-cue-list': PlayerTracklist;
		'pzm-mute-button': PlayerButtonPart;
		'pzm-overlay': PlayerOverlay;
		'pzm-overlay-content': PlayerOverlayContent;
		'pzm-overlay-toggle': PlayerButtonPart;
		'pzm-panel': PlayerPanel;
		'pzm-panel-controls': PlayerPanelControls;
		'pzm-panel-toggle': PlayerButtonPart;
		'pzm-play-button': PlayerButtonPart;
		'pzm-progress': PlayerProgress;
		'pzm-queue-actions': PlayerQueueActions;
		'pzm-queue-button': PlayerQueueButton;
		'pzm-scope': PlayerScope;
		'pzm-scrub-readout': PlayerScrubReadout;
		'pzm-seek-button': PlayerButtonPart;
		'pzm-status': PlayerStatusRegion;
		'pzm-step-button': PlayerButtonPart;
		'pzm-time': PlayerButtonPart;
		'pzm-time-slider': PlayerTimeSlider;
		'pzm-title': PlayerTitle;
		'pzm-track-menu-button': PlayerButtonPart;
		'pzm-track-metadata': PlayerTrackMetadata;
		'pzm-tray': PlayerTray;
		'pzm-volume': PlayerVolume;
	}
}

// Registered before the parts, which need an upgraded control when they connect
const playerElements = [
	['pzm-button', PzmButton],
	['pzm-dial', PzmDial],
	['pzm-slider', PzmSlider],
	['pzm-ticker', PzmTicker],
	['pzm-wavestrip', PzmWavestrip],
	['pzm-root', PlayerRoot],
	['pzm-play-button', PlayerPlayButton],
	['pzm-time', PlayerTime],
	['pzm-step-button', PlayerStepButton],
	['pzm-seek-button', PlayerSeekButton],
	['pzm-title', PlayerTitle],
	['pzm-artist-line', PlayerArtistLine],
	['pzm-artwork', PlayerArtwork],
	['pzm-status', PlayerStatusRegion],
	['pzm-panel-toggle', PlayerPanelToggle],
	['pzm-overlay-toggle', PlayerOverlayToggle],
	['pzm-progress', PlayerProgress],
	['pzm-queue-button', PlayerQueueButton],
	['pzm-track-menu-button', PlayerTrackMenuButton],
	['pzm-mute-button', PlayerMuteButton],
	['pzm-volume', PlayerVolume],
	['pzm-scope', PlayerScope],
	['pzm-scrub-readout', PlayerScrubReadout],
	['pzm-time-slider', PlayerTimeSlider],
	['pzm-track-metadata', PlayerTrackMetadata],
	['pzm-panel', PlayerPanel],
	['pzm-overlay', PlayerOverlay],
	['pzm-overlay-content', PlayerOverlayContent],
	['pzm-bar', PlayerBar],
] as const;

export function definePlayerElements(): void {
	for (const [tag, elementClass] of playerElements) defineOnce(tag, elementClass);
}
