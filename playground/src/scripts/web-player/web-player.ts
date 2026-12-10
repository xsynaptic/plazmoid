import {
	formatClock,
	formatPercent,
	parsePercent,
	PzmButton,
	PzmDial,
	PzmSegmented,
	PzmSlider,
	PzmTicker,
	PzmWaveform,
	PzmWavestrip,
} from '@xsynaptic/plazmoid-ui';

import type { ControlsOf } from '#scripts/find.ts';
import type { StreamState } from '#scripts/web-player/stream.ts';

import { dataHook, readControls } from '#scripts/find.ts';
import { frameLoop } from '#scripts/frame-loop.ts';
import { pairsPerSecond } from '#scripts/seeded-samples.ts';
import { createStream, tracks } from '#scripts/web-player/stream.ts';
import { bindZoom } from '#scripts/zoom.ts';

const barSpec = {
	artist: PzmTicker,
	detail: PzmWaveform,
	next: PzmButton,
	panelButton: PzmButton,
	play: PzmButton,
	previous: PzmButton,
	seek: PzmSlider,
	time: HTMLButtonElement,
	title: PzmTicker,
	wave: PzmWavestrip,
};

interface Bar extends ControlsOf<typeof barSpec> {
	seekButtons: Array<PzmButton>;
	zoomButtons: Array<PzmButton>;
}

const zoomLadder = [30, 45, 70, 105, 160];

const spokenUnits = [
	['hour', 3600],
	['minute', 60],
	['second', 1],
] as const;

function formatSpokenTime(seconds: number): string {
	let rest = Math.floor(seconds);
	const spoken: Array<string> = [];

	for (const [unit, unitSeconds] of spokenUnits) {
		const amount = Math.floor(rest / unitSeconds);

		rest -= amount * unitSeconds;
		if (amount > 0) {
			spoken.push(
				new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'long' }).format(amount),
			);
		}
	}

	return spoken.length > 0 ? spoken.join(' ') : '0 seconds';
}

function readBar(root: Element): Bar {
	return {
		...readControls(root, barSpec, dataHook),
		seekButtons: [...root.querySelectorAll<PzmButton>(':scope [data-seek-by]')],
		zoomButtons: [...root.querySelectorAll<PzmButton>(':scope [data-zoom]')],
	};
}

function writeText(element: HTMLElement, text: string): void {
	if (element.textContent !== text) element.textContent = text;
}

function renderText(state: StreamState, bar: Bar): void {
	const { positionSeconds, track } = state;
	const isRemaining = bar.time.getAttribute('aria-pressed') === 'true';
	const shown = isRemaining ? positionSeconds - track.durationSeconds : positionSeconds;

	if (bar.title.text !== track.title) bar.title.text = track.title;
	if (bar.artist.text !== track.artist) bar.artist.text = track.artist;
	writeText(bar.time, state.isLoaded ? formatClock(shown) : '--:--');
}

function renderAvailability(state: StreamState, bar: Bar): void {
	bar.play.toggleAttribute('busy', state.isWaiting);
	bar.previous.toggleAttribute('soft-disabled', !state.canPrevious);
	bar.next.toggleAttribute('soft-disabled', !state.canNext);
	for (const control of [
		...bar.seekButtons,
		bar.seek,
		bar.wave,
		bar.detail,
		bar.time,
		bar.panelButton,
	]) {
		control.toggleAttribute('disabled', !state.isLoaded);
	}
}

function renderTrack({ samples, track }: StreamState, bar: Bar): void {
	for (const strip of [bar.seek, bar.wave, bar.detail]) strip.max = track.durationSeconds;
	for (const strip of [bar.wave, bar.detail]) strip.markers = track.cues;
	bar.wave.peaks = track.peaks;
	bar.detail.peaks = { pairsPerSecond, samples };
}

function renderPosition(state: StreamState, bar: Bar): void {
	const isPlaying = state.isPlaying && !state.isWaiting;

	for (const strip of [bar.seek, bar.wave, bar.detail]) strip.value = state.positionSeconds;
	bar.seek.buffered = state.buffered;
	bar.wave.buffered = state.buffered;
	if (bar.detail.playing !== isPlaying) bar.detail.playing = isPlaying;
	if (bar.detail.playbackRate !== state.rate) bar.detail.playbackRate = state.rate;
	bar.detail.pending = state.pending;
}

function bindControls(root: Element, stream: ReturnType<typeof createStream>, bar: Bar): void {
	const { mute, panel, rate, volume } = readControls(
		root,
		{ mute: PzmButton, panel: HTMLElement, rate: PzmSegmented, volume: PzmDial },
		dataHook,
	);

	bar.play.addEventListener('change', () => {
		if (!bar.play.pressed) {
			stream.pause();
			return;
		}

		stream.play();
	});
	bar.previous.addEventListener('click', () => {
		stream.previous();
	});
	bar.next.addEventListener('click', () => {
		stream.next();
	});
	for (const button of bar.seekButtons) {
		button.addEventListener('click', () => {
			stream.seek(stream.state.positionSeconds + Number(button.dataset.seekBy));
		});
	}
	for (const strip of [bar.seek, bar.wave, bar.detail]) {
		strip.addEventListener('change', () => {
			stream.seek(strip.value);
		});
		strip.formatValue = (seconds) => {
			const cue = stream.state.track.cues?.findLast((entry) => entry.start <= seconds);

			return cue ? `${formatClock(seconds)} · ${cue.label}` : formatClock(seconds);
		};
		strip.formatSpokenValue = formatSpokenTime;
	}
	bar.time.addEventListener('click', () => {
		bar.time.setAttribute('aria-pressed', String(bar.time.getAttribute('aria-pressed') !== 'true'));
	});
	bar.panelButton.addEventListener('change', () => {
		panel.hidden = !bar.panelButton.pressed;
	});
	rate.addEventListener('change', () => {
		stream.setRate(Number(rate.value));
	});
	mute.addEventListener('change', () => {
		volume.dimmed = mute.pressed;
	});
	volume.formatValue = formatPercent;
	volume.parseValue = parsePercent;
}

function bindPlayer(root: Element): void {
	const bar = readBar(root);
	const stream = createStream(tracks);
	let shownSamples: Int8Array | undefined;
	const loop = frameLoop((elapsedSeconds) => {
		const { hasLanded, isActive } = stream.tick(elapsedSeconds);
		const { state } = stream;

		if (hasLanded) bar.detail.repaint();
		if (state.samples !== shownSamples) {
			shownSamples = state.samples;
			renderTrack(state, bar);
		}
		if (bar.play.pressed !== state.isPlaying) bar.play.pressed = state.isPlaying;
		renderText(state, bar);
		renderAvailability(state, bar);
		renderPosition(state, bar);

		return isActive;
	});

	bindControls(root, stream, bar);
	bindZoom({ buttons: bar.zoomButtons, ladder: zoomLadder, start: 2, waveform: bar.detail });
	bar.detail.readTime = () => stream.state.positionSeconds;
	bar.detail.requestPeaks = (fromSeconds, toSeconds) => {
		stream.wantSamples(fromSeconds, toSeconds);
		loop.wake();
	};
	root.addEventListener('change', loop.wake);
	root.addEventListener('click', loop.wake);
	loop.start();
}

for (const root of document.querySelectorAll('[data-web-player]')) bindPlayer(root);
