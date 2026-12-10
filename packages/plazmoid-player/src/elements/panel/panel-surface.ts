import type { PlayerStore, QueuedTrack, TrackDetail } from '@xsynaptic/plazmoid-core';
import type { WaveMarker } from '@xsynaptic/plazmoid-ui';

import { bind, displayedDetail, displayedTrack, isLoaded } from '@xsynaptic/plazmoid-core';
import { PzmWaveform } from '@xsynaptic/plazmoid-ui';
import '@xsynaptic/plazmoid-ui/define/wave-tint';
import { defineOnce, requireChild, template } from '@xsynaptic/plazmoid-ui/element';

import type { PlayerContext } from '#elements/player-context.ts';

import { PlayerPanelControls } from '#elements/panel/panel-controls.ts';
import { formatSpokenPosition } from '#elements/time-slider/spoken-time.ts';
import { panelZoomMax, panelZoomMin } from '#view/zoom-levels.ts';
import { bindAdjacentWaves } from '#waveform/bind-adjacent-waves.ts';
import { bindLoadedWaveform } from '#waveform/bind-loaded-waveform.ts';
import { toPanelMarkers, withTrackStart } from '#waveform/cue-markers.ts';

interface PanelSource {
	detail: TrackDetail | undefined;
	isTrackLoaded: boolean;
	track: QueuedTrack | undefined;
}

const renderSurface = template(
	/* HTML */ `
		<div>
			<pzm-waveform
				key-step="1"
				pending-delay="400"
				reduced-motion="scroll"
				spoken-step="1"
				step="0"
				wheel-zoom
				zoomable
			></pzm-waveform>
			<p class="pzm-panel-now"></p>
			<pzm-panel-controls></pzm-panel-controls>
		</div>
	`,
	HTMLDivElement,
);

export function connectPanelSurface(
	panel: HTMLElement,
	context: PlayerContext,
	signal: AbortSignal,
): void {
	const { labels, store, view } = context;

	defineOnce('pzm-panel-controls', PlayerPanelControls);
	defineOnce('pzm-waveform', PzmWaveform);

	panel.removeAttribute('aria-hidden');
	panel.setAttribute('aria-label', labels.waveformPanel);
	panel.setAttribute('role', 'group');
	panel.replaceChildren(...renderSurface().children);

	const waveform = requireChild(panel, 'pzm-waveform', PzmWaveform);
	// The waveform's own labels are hidden from assistive tech, so the current Track is said here
	const now = requireChild(panel, '.pzm-panel-now', HTMLParagraphElement);

	waveform.setAttribute('aria-label', labels.waveformSeek);
	// A `max` of 0 is a length nobody knows yet
	waveform.formatSpokenValue = (seconds) =>
		formatSpokenPosition(labels.seekPosition, waveform, {
			currentSeconds: seconds,
			durationSeconds: waveform.max || undefined,
		});
	waveform.renderLabel = renderLabel;
	waveform.zoomMax = panelZoomMax;
	waveform.zoomMin = panelZoomMin;
	waveform.addEventListener(
		'change',
		() => {
			store.getState().seek(waveform.value);
		},
		{ signal },
	);
	waveform.addEventListener(
		'pzm-zoom',
		() => {
			view.getState().setPanelZoom(waveform.zoom);
		},
		{ signal },
	);
	waveform.addEventListener(
		'pzm-marker',
		() => {
			now.textContent = waveform.currentMarker?.label ?? '';
		},
		{ signal },
	);

	bind(
		store,
		selectPanelSource,
		(source) => {
			showTrack(waveform, source, labels.timestampsPartial);
		},
		signal,
	);
	bindLoadedWaveform(waveform, store, signal, { showsPending: true });
	bindAdjacentWaves(waveform, store, signal);
	bindPlayback(waveform, context, signal);
}

function bindPlayback(
	waveform: PzmWaveform,
	{ store, view }: PlayerContext,
	signal: AbortSignal,
): void {
	bind(
		store,
		(state) => state.currentTimeSeconds,
		(seconds) => {
			waveform.value = seconds;
		},
		signal,
	);
	bind(
		store,
		(state) => state.status === 'playing',
		(isPlaying) => {
			waveform.playing = isPlaying;
		},
		signal,
	);
	bind(
		view,
		(state) => state.panelPxPerSecond,
		(pxPerSecond) => {
			waveform.zoom = pxPerSecond;
		},
		signal,
	);
}

function renderLabel({ artist, label = '', title }: WaveMarker, element: HTMLElement): void {
	if (typeof artist !== 'string' || typeof title !== 'string' || artist === '') {
		element.textContent = label;

		return;
	}

	const artistPart = document.createElement('span');

	artistPart.className = 'pzm-panel-label-artist';
	artistPart.textContent = artist;
	element.append(artistPart, ` - ${title}`);
}

function selectPanelSource(state: PlayerStore): PanelSource {
	return {
		detail: displayedDetail(state),
		isTrackLoaded: isLoaded(state),
		track: displayedTrack(state),
	};
}

function showTrack(
	waveform: PzmWaveform,
	{ detail, isTrackLoaded, track }: PanelSource,
	partialNote: string,
): void {
	const cuePoints = detail?.cuePoints ?? [];
	const cues = toPanelMarkers(cuePoints, detail?.trackCount ?? cuePoints.length, partialNote);

	waveform.disabled = !isTrackLoaded;
	waveform.markers = track ? withTrackStart(cues, track) : cues;
}
