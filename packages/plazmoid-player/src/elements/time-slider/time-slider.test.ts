import type { CuePoint } from '@xsynaptic/plazmoid-core';
import type { MockInstance } from 'vitest';

import { PzmWavestrip } from '@xsynaptic/plazmoid-ui';
import { formatVersion } from '@xsynaptic/plazmoid-wavedata';
import { afterEach, assert, beforeEach, describe, expect, test, vi } from 'vitest';

import { landDetail, mount, sampleTrack } from '#test/mount.ts';
import { sampleWaveform } from '#test/wavedata.ts';

// Bytes 170, 85 and 0: −20 dB, −40 dB and silence; no address, since the strip needs none
const { url: _url, ...waveform } = sampleWaveform('a', { overview: 'qlUA' });

function cue(startSeconds: number): CuePoint {
	return { artistLine: 'Forest Signal', startSeconds, title: String(startSeconds) };
}

function mountSlider(options: {
	cuePoints?: Array<CuePoint>;
	currentTimeSeconds: number;
	durationSeconds: number;
}) {
	const mounted = mount('pzm-time-slider');
	const track = sampleTrack('a', { durationMs: options.durationSeconds * 1000 });

	mounted.store.getState().playQueue([track], 'a');
	landDetail(mounted.store, 'a', {
		waveform,
		...(options.cuePoints === undefined ? {} : { cuePoints: options.cuePoints }),
	});
	mounted.fake.callbacks.current?.onTime(options.currentTimeSeconds);

	return {
		...mounted,
		seeks: () => mounted.fake.engine.seek.mock.calls.map(([seconds]) => seconds),
		strip: requireStrip(mounted.part),
	};
}

function boxCanvas(strip: PzmWavestrip): HTMLElement {
	const control = strip.querySelector<HTMLElement>('.pzm-wavestrip');
	const canvas = strip.querySelector('canvas');
	assert(control && canvas, 'The strip is not drawn');

	vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(
		DOMRect.fromRect({ height: 40, width: strip.max }),
	);

	return control;
}

function pointAt(
	strip: PzmWavestrip,
	[type, pointerType]: [string, 'mouse' | 'touch'],
	seconds: number,
): void {
	boxCanvas(strip).dispatchEvent(
		new PointerEvent(type, {
			bubbles: true,
			button: 0,
			clientX: seconds,
			clientY: 30,
			pointerId: 1,
			pointerType,
		}),
	);
}

let toggle: MockInstance<HTMLElement['togglePopover']>;

function readout(part: HTMLElement): string | undefined {
	const bubble = part.querySelector('.pzm-wavestrip-readout');
	const { calls, contexts } = toggle.mock;
	if (!bubble || calls[contexts.lastIndexOf(bubble)]?.[0] !== true) return undefined;

	return [...(bubble.querySelector('span')?.children ?? [])]
		.map((span) => span.textContent + (span.matches('[data-separated]') ? ' -' : ''))
		.join('|');
}

function pressEnter(target: Element | null): void {
	target?.dispatchEvent(
		new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }),
	);
}

function typeEntry(strip: PzmWavestrip, text: string): void {
	const entry = strip.querySelector('input');

	if (!entry) throw new Error('The strip rendered no entry');

	pressEnter(strip.querySelector('[role="slider"]'));
	entry.value = text;
	pressEnter(entry);
}

function requireStrip(part: HTMLElement): PzmWavestrip {
	const strip = part.querySelector('pzm-wavestrip');

	if (!(strip instanceof PzmWavestrip)) throw new TypeError('The slider rendered no wave strip');

	return strip;
}

beforeEach(() => {
	toggle = vi.spyOn(HTMLElement.prototype, 'togglePopover');
});

afterEach(() => {
	document.body.replaceChildren();
});

describe('<pzm-time-slider>', () => {
	test('follows the position across the duration the element reports', () => {
		const { strip } = mountSlider({ currentTimeSeconds: 50, durationSeconds: 200 });

		expect(strip.max).toBe(200);
		expect(strip.value).toBe(50);
		expect(strip.disabled).toBe(false);
		expect(strip.getAttribute('aria-hidden')).toBe('false');
		expect(Array.from(strip.peaks ?? [], (peak) => Number(peak.toFixed(4)))).toStrictEqual([
			1, 0.1, 0,
		]);
	});

	test('seeks once to where the strip commits', () => {
		const { seeks, strip } = mountSlider({ currentTimeSeconds: 50, durationSeconds: 200 });

		strip.value = 120;
		strip.dispatchEvent(new Event('input'));
		expect(seeks()).toEqual([]);

		strip.dispatchEvent(new Event('change'));
		expect(seeks()).toEqual([120]);
	});

	test('seeks to a typed clock, and not at all when the entry is emptied', () => {
		const { seeks, strip } = mountSlider({ currentTimeSeconds: 50, durationSeconds: 200 });

		typeEntry(strip, '');
		expect(seeks()).toEqual([]);

		typeEntry(strip, '2:00');
		expect(seeks()).toEqual([120]);
	});

	test('marks each cue point at its start, named by its artist and title', () => {
		const { strip } = mountSlider({
			cuePoints: [cue(30), cue(90)],
			currentTimeSeconds: 0,
			durationSeconds: 200,
		});

		expect(strip.markers).toEqual([
			{ artist: 'Forest Signal', label: 'Forest Signal - 30', start: 30, title: '30' },
			{ artist: 'Forest Signal', label: 'Forest Signal - 90', start: 90, title: '90' },
		]);
	});

	test('speaks the position against the duration', () => {
		const { strip } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 3000 });

		expect(strip.formatSpokenValue?.(65)).toBe('1 minute, 5 seconds of 50 minutes');
	});

	test('reads out the time it shows and the cue point covering it', () => {
		const { part, strip } = mountSlider({
			cuePoints: [cue(30), cue(90)],
			currentTimeSeconds: 0,
			durationSeconds: 200,
		});

		expect(readout(part)).toBeUndefined();

		pointAt(strip, ['pointermove', 'mouse'], 45);
		expect(readout(part)).toBe('0:45 -|Forest Signal|30');

		pointAt(strip, ['pointermove', 'mouse'], 12);
		expect(readout(part)).toBe('0:12||');

		pointAt(strip, ['pointerleave', 'mouse'], 12);
		expect(readout(part)).toBeUndefined();
	});

	test('previews under a held finger, and lets go when the hold ends', () => {
		const { strip, view } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 200 });

		pointAt(strip, ['pointerdown', 'touch'], 80);
		pointAt(strip, ['pointermove', 'touch'], 100.5);
		expect(view.getState().scrubPreviewSeconds).toBe(100.5);

		pointAt(strip, ['pointerup', 'touch'], 100.5);
		expect(view.getState().scrubPreviewSeconds).toBeUndefined();
	});

	test('never previews what a mouse shows', () => {
		const { part, strip, view } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 200 });

		pointAt(strip, ['pointermove', 'mouse'], 100);
		expect(readout(part)).toBe('1:40||');
		expect(view.getState().scrubPreviewSeconds).toBeUndefined();
	});

	test('is inert before a track loads, naming a cue point only at its start and with no clock', () => {
		const { part, store } = mount('pzm-time-slider');

		store.getState().loadQueue([sampleTrack('a', { durationMs: 200_000 })]);
		landDetail(store, 'a', { cuePoints: [cue(50)], waveform });

		const strip = requireStrip(part);

		expect(strip.disabled).toBe(true);
		expect(strip.getAttribute('aria-hidden')).toBe('true');
		expect(strip.max).toBe(200);

		pointAt(strip, ['pointermove', 'mouse'], 80);
		expect(readout(part)).toBeUndefined();

		pointAt(strip, ['pointermove', 'mouse'], 50);
		expect(readout(part)).toBe('|Forest Signal|50');
	});

	test('draws no overview from a descriptor of a format version it does not know', () => {
		const { store, strip } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 200 });

		expect(strip.peaks).toBeDefined();
		landDetail(store, 'a', { waveform: { ...waveform, formatVersion: formatVersion + 1 } });

		expect(strip.peaks).toBeUndefined();
	});

	test('draws a plain groove for an overview past the 400-bucket ceiling rather than throwing', () => {
		const { store, strip } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 200 });

		landDetail(store, 'a', { waveform: { ...waveform, overview: btoa('\u{FF}'.repeat(200_000)) } });

		expect(strip.peaks).toBeUndefined();
	});

	test('clears the last peaks on the same strip for a track measured without them', () => {
		const { part, store, strip } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 200 });

		store.getState().playTrack(sampleTrack('b', { durationMs: 200_000 }));

		expect(requireStrip(part)).toBe(strip);
		expect(strip.peaks).toBeUndefined();
		expect(strip.disabled).toBe(false);
	});
});
