import type { CuePoint } from '@xsynaptic/plazmoid-core';

import { PzmWavestrip } from '@xsynaptic/plazmoid-ui';
import { formatVersion } from '@xsynaptic/plazmoid-wavedata';
import { afterEach, assert, describe, expect, test, vi } from 'vitest';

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

function show(strip: PzmWavestrip, seconds: number | undefined, pointerType?: string): void {
	vi.spyOn(strip, 'pointerType', 'get').mockReturnValue(pointerType);
	vi.spyOn(strip, 'readoutShown', 'get').mockReturnValue({
		isOpen: seconds !== undefined,
		value: seconds,
	});
	strip.dispatchEvent(new Event('pzm-readout'));
}

function readout(part: HTMLElement): string | undefined {
	const label = part.querySelector<HTMLSpanElement>('.pzm-cue-label');

	if (!label || label.hidden) return undefined;

	return [...label.children].map((span) => span.textContent).join('|');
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
			{ label: 'Forest Signal - 30', start: 30 },
			{ label: 'Forest Signal - 90', start: 90 },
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

		show(strip, 45, 'mouse');
		expect(readout(part)).toBe('0:45|Forest Signal|30');
		expect(part.querySelector('.pzm-cue-label')?.hasAttribute('data-above')).toBe(false);

		show(strip, 12);
		expect(readout(part)).toBe('0:12||');

		show(strip, undefined);
		expect(readout(part)).toBeUndefined();
	});

	test('places the readout on the row of the cue point covering the time, or the first before any, from inside the edge of its frame', () => {
		const { part, strip } = mountSlider({
			cuePoints: [cue(30), cue(90)],
			currentTimeSeconds: 0,
			durationSeconds: 200,
		});
		const frame = part.querySelector('.pzm-progress-strip');

		assert(frame instanceof HTMLElement);

		const placed = (): Array<string | undefined> =>
			['x', 'y', 'room'].map((name) =>
				part
					.querySelector<HTMLElement>('.pzm-cue-label')
					?.style.getPropertyValue(`--_pzm-cue-${name}`),
			);

		vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(
			DOMRect.fromRect({ width: 300, x: 50, y: 100 }),
		);
		vi.spyOn(frame, 'clientLeft', 'get').mockReturnValue(1);
		vi.spyOn(frame, 'clientTop', 'get').mockReturnValue(1);
		vi.spyOn(frame, 'clientWidth', 'get').mockReturnValue(298);
		vi.spyOn(strip, 'clientXOf').mockImplementation((seconds) => 55 + seconds);
		vi.spyOn(strip, 'markerPart').mockImplementation((index) => {
			const dot = document.createElement('div');

			vi.spyOn(dot, 'getBoundingClientRect').mockReturnValue(
				DOMRect.fromRect({ height: 6, y: 105 + 20 * index }),
			);

			return dot;
		});

		show(strip, 100);
		expect(placed()).toStrictEqual(['104px', '27px', '194px']);

		show(strip, 12);
		expect(placed()).toStrictEqual(['16px', '7px', '282px']);
	});

	test('previews and reads out above a held finger, and lets go when the hold ends', () => {
		const { part, strip, view } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 200 });

		show(strip, 100.6, 'touch');
		expect(view.getState().scrubPreviewSeconds).toBe(100.6);
		expect(part.querySelector('.pzm-cue-label')?.hasAttribute('data-above')).toBe(true);

		show(strip, undefined, 'touch');
		expect(view.getState().scrubPreviewSeconds).toBeUndefined();
	});

	test('never previews what a mouse shows', () => {
		const { strip, view } = mountSlider({ currentTimeSeconds: 0, durationSeconds: 200 });

		show(strip, 100, 'mouse');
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

		show(strip, 80, 'mouse');
		expect(readout(part)).toBeUndefined();

		show(strip, 50, 'mouse');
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
