import type { CuePoint, PlayerStore } from '@xsynaptic/plazmoid-core';
import type { ReadoutRender, WaveMarker } from '@xsynaptic/plazmoid-ui';

import {
	bind,
	displayedDetail,
	displayedTrack,
	isLoaded,
	toDurationSeconds,
} from '@xsynaptic/plazmoid-core';
import { PzmWavestrip } from '@xsynaptic/plazmoid-ui';
import {
	appendOnce,
	PzmBaseElement,
	requireChild,
	template,
	writeText,
} from '@xsynaptic/plazmoid-ui/element';

import type { PlayerLabels } from '#types.ts';

import { bindBuffered } from '#elements/bind-buffered.ts';
import { bindScrubPreview } from '#elements/bind-scrub-preview.ts';
import { bindSeek } from '#elements/bind-seek.ts';
import { playerContext } from '#elements/player-context.ts';
import { formatSpokenPosition } from '#elements/time-slider/spoken-time.ts';
import { toStripMarkers } from '#waveform/cue-markers.ts';
import { knownWaveform } from '#waveform/known-waveform.ts';
import { decodeOverview } from '#waveform/overview-values.ts';

interface StripView {
	cueDurationSeconds: number | undefined;
	cuePoints: ReadonlyArray<CuePoint> | undefined;
	durationSeconds: number | undefined;
	isLoaded: boolean;
	// As the detail carries it, so the view compares by value
	overview: string | undefined;
}

const noCuePoints: ReadonlyArray<CuePoint> = [];

const renderFrame = template(
	/* HTML */ `
		<div class="pzm-progress-strip">
			<pzm-wavestrip
				cancellable
				double-press="none"
				fill
				key-step="5"
				readout
				readout-placement="lane"
				spoken-step="1"
				step="0"
			></pzm-wavestrip>
		</div>
	`,
	HTMLDivElement,
);

export class PlayerTimeSlider extends PzmBaseElement {
	readonly #frame = renderFrame();

	protected connect(signal: AbortSignal): void {
		const { formatClock, isProgressStripScreen, labels, store, view } = playerContext(this);
		let shown: StripView | undefined;

		this.#frame.classList.toggle('pzm-screen', isProgressStripScreen);
		appendOnce(this, this.#frame);

		const strip = requireChild(this.#frame, 'pzm-wavestrip', PzmWavestrip);

		strip.setAttribute('aria-label', labels.seek);
		strip.formatClock = formatClock;
		strip.renderReadout = cueReadout(strip, () => shown);
		bind(
			store,
			selectStrip,
			(view) => {
				shown = view;
				showStrip(strip, view, labels);
			},
			signal,
		);
		bindSeek(strip, store, signal);
		bindBuffered(strip, store, signal);
		bindScrubPreview(strip, view.getState().setScrubPreview, signal);
	}
}

function isTimed(view: StripView): boolean {
	return view.isLoaded && view.durationSeconds !== undefined;
}

function cueReadout(strip: PzmWavestrip, readView: () => StripView | undefined): ReadoutRender {
	const time = renderPart('pzm-cue-time');
	const artist = renderPart('pzm-cue-artist');
	const title = renderPart('pzm-cue-title');

	return ({ marker, seconds }, element) => {
		const view = readView();
		const hasClock = view !== undefined && isTimed(view);
		const cue = hasClock || marker?.start === seconds ? marker : undefined;

		if (!element.hasChildNodes()) element.append(time, artist, title);
		writeText(time, hasClock ? strip.formatClock(seconds) : '');
		writeText(artist, textOf(cue, 'artist'));
		writeText(title, textOf(cue, 'title'));
		time.toggleAttribute('data-separated', hasClock && textOf(cue, 'label') !== '');
	};
}

function renderPart(className: string): HTMLSpanElement {
	const part = document.createElement('span');

	part.className = className;

	return part;
}

function selectStrip(state: PlayerStore): StripView {
	const detail = displayedDetail(state);

	return {
		cueDurationSeconds: toDurationSeconds(displayedTrack(state)),
		cuePoints: detail?.cuePoints,
		durationSeconds: state.durationSeconds,
		isLoaded: isLoaded(state),
		overview: knownWaveform(detail)?.overview,
	};
}

function showStrip(strip: PzmWavestrip, view: StripView, labels: PlayerLabels): void {
	strip.setAttribute('aria-hidden', String(!isTimed(view)));
	strip.disabled = !isTimed(view);
	strip.max = view.durationSeconds ?? view.cueDurationSeconds ?? 0;
	strip.peaks = view.overview === undefined ? undefined : decodeOverview(view.overview);
	strip.markers = toStripMarkers(view.cuePoints ?? noCuePoints);
	strip.formatSpokenValue = (seconds) =>
		formatSpokenPosition(labels.seekPosition, strip, {
			currentSeconds: seconds,
			durationSeconds: view.durationSeconds,
		});
}

function textOf(marker: undefined | WaveMarker, key: string): string {
	const text = marker?.[key];

	return typeof text === 'string' ? text : '';
}
