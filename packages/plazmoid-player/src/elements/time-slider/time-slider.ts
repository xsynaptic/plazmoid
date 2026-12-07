import type { CuePoint, PlayerStore } from '@xsynaptic/plazmoid-core';

import {
	bind,
	cueIndexAt,
	displayedDetail,
	displayedTrack,
	isLoaded,
	toDurationSeconds,
} from '@xsynaptic/plazmoid-core';
import { formatClock, SonicWavestrip } from '@xsynaptic/sonic-ui';

import type { LabelPlacement } from '#elements/time-slider/label-placement.ts';
import type { PlayerLabels } from '#types.ts';

import { bindBuffered } from '#elements/bind-buffered.ts';
import { bindScrubPreview } from '#elements/bind-scrub-preview.ts';
import { playerContext } from '#elements/player-context.ts';
import { PlayerElement } from '#elements/player-element.ts';
import { labelPlacement } from '#elements/time-slider/label-placement.ts';
import { formatSpokenPosition } from '#elements/time-slider/spoken-time.ts';
import { observeResize } from '#lib/observe-resize.ts';
import { requireChild, template } from '#lib/render.ts';
import { writeText } from '#lib/write-text.ts';
import { toStripMarkers } from '#waveform/cue-markers.ts';
import { knownWaveform } from '#waveform/known-waveform.ts';
import { decodeOverview } from '#waveform/overview-values.ts';

interface Readout {
	cuePoint: CuePoint | undefined;
	hasClock: boolean;
	index: number;
	isAbove: boolean;
	seconds: number;
}

// Frame-relative, so the frame moving without resizing leaves them true
interface StripGeometry {
	frameWidth: number;
	markerRows: ReadonlyArray<number>;
	stripStart: number;
}

interface StripParts {
	artist: HTMLSpanElement;
	frame: HTMLDivElement;
	label: HTMLSpanElement;
	strip: SonicWavestrip;
	time: HTMLSpanElement;
	title: HTMLSpanElement;
}

interface LabelPosition extends LabelPlacement {
	x: number;
	y: number;
}

interface ReadoutSource {
	readGeometry: () => StripGeometry;
	readView: () => StripView | undefined;
}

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
		<div class="pzm-waveform-frame">
			<sonic-wavestrip
				cancellable
				double-press="none"
				fill
				key-step="5"
				spoken-step="1"
				step="0"
			></sonic-wavestrip
			><span aria-hidden="true" class="pzm-cue-label" hidden
				><span class="pzm-cue-time"></span><span class="pzm-cue-artist"></span
				><span class="pzm-cue-title"></span
			></span>
		</div>
	`,
	HTMLDivElement,
);

export class PlayerTimeSlider extends PlayerElement {
	readonly #frame = renderFrame();

	protected connect(signal: AbortSignal): void {
		const { labels, store, view } = playerContext(this);
		let shown: StripView | undefined;
		let geometry: StripGeometry | undefined;

		this.appendOnce(this.#frame);

		const parts = readParts(this.#frame);
		const { strip } = parts;

		strip.setAttribute('aria-label', labels.seek);
		strip.addEventListener(
			'change',
			() => {
				store.getState().seek(strip.value);
			},
			{ signal },
		);

		bind(
			store,
			selectStrip,
			(view) => {
				shown = view;
				geometry = undefined;
				showStrip(strip, view, labels);
			},
			signal,
		);
		observeResize(
			this.#frame,
			() => {
				geometry = undefined;
			},
			signal,
		);
		bind(
			store,
			(state) => state.currentTimeSeconds,
			(seconds) => {
				strip.value = seconds;
			},
			signal,
		);
		bindBuffered(strip, store, signal);
		bindReadout(
			parts,
			{
				readGeometry: () => (geometry = geometry ?? measureStrip(parts)),
				readView: () => shown,
			},
			signal,
		);
		bindScrubPreview(strip, view.getState().setScrubPreview, signal);
	}
}

// Reads before writes, so a move lays the label out once
function bindReadout(
	parts: StripParts,
	{ readGeometry, readView }: ReadoutSource,
	signal: AbortSignal,
): void {
	const show = (): void => {
		const view = readView();
		const readout = view && readoutFor(parts.strip, view);

		if (!readout) {
			parts.label.hidden = true;
			return;
		}

		const { frameWidth, markerRows, stripStart } = readGeometry();
		const { strip } = parts;
		const x = stripStart + strip.clientXOf(readout.seconds) - strip.clientXOf(strip.min);
		const y = readout.isAbove ? 0 : (markerRows[Math.max(0, readout.index)] ?? 0);

		parts.label.hidden = false;
		writeReadout(parts, readout, { ...labelPlacement(x, frameWidth), x, y });
	};

	for (const type of ['input', 'sonic-hover', 'sonic-reveal']) {
		parts.strip.addEventListener(type, show, { signal });
	}
}

function isTimed(view: StripView): boolean {
	return view.isLoaded && view.durationSeconds !== undefined;
}

function isHeld(strip: SonicWavestrip): boolean {
	if (strip.revealed) return true;

	return strip.pointerType === 'mouse' && strip.dragging && !strip.cancelling;
}

function readoutFor(strip: SonicWavestrip, view: StripView): Readout | undefined {
	const isHolding = isHeld(strip);
	const seconds = isHolding ? strip.value : strip.hoverValue;
	if (seconds === undefined) return undefined;

	const cuePoints = view.cuePoints ?? noCuePoints;
	const index = cueIndexAt(cuePoints, seconds);
	const cuePoint = cuePoints[index];
	const hasClock = isTimed(view);

	// An unloaded strip has no clock to give, and names a cue point only on its dot
	if (!hasClock && cuePoint?.startSeconds !== seconds) return undefined;

	return {
		cuePoint,
		hasClock,
		index,
		isAbove: isHolding && strip.pointerType === 'touch',
		seconds,
	};
}

function measureStrip({ frame, strip }: StripParts): StripGeometry {
	const box = frame.getBoundingClientRect();
	const dots = strip.querySelectorAll<HTMLElement>('.sonic-wavestrip-marker');

	return {
		frameWidth: box.width,
		markerRows: Array.from(dots, (dot) => dot.offsetTop + dot.offsetHeight / 2),
		stripStart: strip.clientXOf(strip.min) - box.left,
	};
}

function readParts(frame: HTMLDivElement): StripParts {
	const label = requireChild(frame, '.pzm-cue-label', HTMLSpanElement);

	return {
		artist: requireChild(label, '.pzm-cue-artist', HTMLSpanElement),
		frame,
		label,
		strip: requireChild(frame, 'sonic-wavestrip', SonicWavestrip),
		time: requireChild(label, '.pzm-cue-time', HTMLSpanElement),
		title: requireChild(label, '.pzm-cue-title', HTMLSpanElement),
	};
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

function showStrip(strip: SonicWavestrip, view: StripView, labels: PlayerLabels): void {
	strip.setAttribute('aria-hidden', String(!isTimed(view)));
	strip.disabled = !isTimed(view);
	strip.max = view.durationSeconds ?? view.cueDurationSeconds ?? 0;
	strip.peaks = view.overview === undefined ? undefined : decodeOverview(view.overview);
	strip.markers = toStripMarkers(view.cuePoints ?? noCuePoints);
	strip.formatSpokenValue = (seconds) =>
		formatSpokenPosition(labels.seekPosition, seconds, view.durationSeconds);
}

function writeReadout(
	{ artist, label, time, title }: StripParts,
	{ cuePoint, hasClock, isAbove, seconds }: Readout,
	{ room, side, x, y }: LabelPosition,
): void {
	label.toggleAttribute('data-above', isAbove);
	label.dataset.side = side;
	label.style.setProperty('--_pzm-cue-room', `${String(room)}px`);
	label.style.setProperty('--_pzm-cue-x', `${String(x)}px`);
	label.style.setProperty('--_pzm-cue-y', `${String(y)}px`);
	writeText(artist, cuePoint?.artistLine ?? '');
	writeText(time, hasClock ? formatClock(seconds) : '');
	writeText(title, cuePoint?.title ?? '');
}
