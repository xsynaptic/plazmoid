import { afterEach, assert, expect, test, vi } from 'vitest';

import type { WaveformBands } from '#lib/band-levels.ts';
import type { PeaksSource } from '#lib/peaks-source.ts';

import '#define/wave-tint.ts';
import '#define/waveform.ts';
import { PzmWaveform } from '#elements/waveform.ts';
import { staticPeaks } from '#lib/peaks-source.ts';

import {
	FakeIntersectionObserver,
	FakeResizeObserver,
	installCanvasFakes,
} from './canvas-fakes.ts';
import { mountControl, pointerAt, pressKey, recordEvents, touchAt, wheelAt } from './helpers.ts';

afterEach(() => {
	document.body.replaceChildren();
});

function mountWaveform(attributes: string): { control: HTMLElement; waveform: PzmWaveform } {
	const { control, host: waveform } = mountControl('pzm-waveform', attributes);

	FakeResizeObserver.instances.at(-1)?.report([490, 96], [490, 96]);

	return { control, waveform };
}

function boxCanvas(control: HTMLElement): void {
	const canvas = control.querySelector('canvas');
	assert(canvas, 'The waveform has no canvas');

	vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 0, 490, 96));
}

function playheadAt(control: HTMLElement): number {
	const line = control.querySelector<HTMLElement>('.pzm-waveform-playhead');

	return Number(line?.style.getPropertyValue('translate').replace('cqi', ''));
}

test('a drag right walks back, Shift fine-tunes it, and the release changes once', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" step="0" value="100"');
	const changed: Array<number> = [];

	flushFrames();
	waveform.addEventListener('change', () => {
		changed.push(waveform.value);
	});
	pointerAt(control, 'pointerdown', { clientX: 200 });
	pointerAt(control, 'pointermove', { clientX: 340 });
	expect(waveform.value).toBeCloseTo(98, 9);

	pointerAt(control, 'pointermove', { clientX: 480, shiftKey: true });
	expect(waveform.value).toBeCloseTo(97.8, 9);

	pointerAt(control, 'pointerup', { clientX: 480 });
	expect(changed).toHaveLength(1);
});

test('a drag starts from the time the last frame drew, not the value', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" step="0" value="100"');

	waveform.readTime = () => 100.3;
	flushFrames();
	pointerAt(control, 'pointerdown', { clientX: 200 });
	pointerAt(control, 'pointermove', { clientX: 270 });

	expect(waveform.value).toBeCloseTo(99.3, 9);
});

test('a drag the browser cancels keeps where it went and changes', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" step="0" value="100"');
	const events = recordEvents(document.body);

	flushFrames();
	pointerAt(control, 'pointerdown', { clientX: 200 });
	pointerAt(control, 'pointermove', { clientX: 340 });
	pointerAt(control, 'pointercancel', { clientX: 340 });

	expect(waveform.value).toBeCloseTo(98, 9);
	expect(events.at(-1)).toBe('change');
});

test('a frame where nothing moved writes nothing to the ghost', () => {
	const { flushFrames } = installCanvasFakes();
	const { control } = mountWaveform('max="300" playing step="0" value="100"');
	const ghost = control.querySelector<HTMLElement>('.pzm-waveform-ghost');
	assert(ghost, 'The waveform has no ghost');

	const observer = new MutationObserver(() => {
		// Read through `takeRecords`
	});

	observer.observe(ghost, { attributes: true });
	flushFrames();
	pointerAt(control, 'pointerdown', { clientX: 200 });
	pointerAt(control, 'pointermove', { clientX: 340 });
	flushFrames();
	expect(ghost.hidden).toBe(false);
	expect(observer.takeRecords().length).toBeGreaterThan(0);

	flushFrames();
	expect(observer.takeRecords()).toEqual([]);
});

test('the source is asked at the current zoom, and not out of view', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="300" step="0" value="100"');
	const requests: Array<[number, number]> = [];

	waveform.source = {
		...staticPeaks(),
		request: (from, to) => {
			requests.push([from, to]);
		},
	};
	flushFrames();
	waveform.zoom = 35;
	flushFrames();
	expect(requests.at(-1)).toEqual([79, 137]);

	const asked = requests.length;

	FakeIntersectionObserver.instances.at(-1)?.report(false);
	waveform.value = 150;
	flushFrames();
	expect(requests).toHaveLength(asked);
});

test('under reduced motion the playhead pages', () => {
	const { flushFrames } = installCanvasFakes({ isReducedMotion: true });

	const { control } = mountWaveform('max="300" step="0" value="13.9"');

	flushFrames();
	expect(playheadAt(control)).toBeCloseTo((6.9 / 7) * 100, 6);
});

function carriedAt(playbackRate: number): number {
	const { flushFrames } = installCanvasFakes({ isReducedMotion: true });
	const { control, waveform } = mountWaveform(
		`max="300" playing playback-rate="${String(playbackRate)}" step="0" value="7"`,
	);

	waveform.readTime = () => 7;
	flushFrames(1000);
	flushFrames(1100);

	return playheadAt(control);
}

test('the playback rate scales how far a frame carries the playhead past a stale source', () => {
	const atUnity = carriedAt(1);

	expect(atUnity).toBeGreaterThan(0);
	expect(carriedAt(2)).toBeCloseTo(atUnity * 2, 6);
});

test.each(['0', '-2', 'fast', 'Infinity'])(
	'a playback rate of %s falls back to 1',
	(playbackRate) => {
		const { waveform } = mountWaveform(`playback-rate="${playbackRate}"`);

		expect(waveform.playbackRate).toBe(1);
	},
);

test.each(['0', 'wide'])('a zoom of %s falls back to the default', (zoom) => {
	const { waveform } = mountWaveform(`zoom="${zoom}"`);

	expect(waveform.zoom).toBe(mountWaveform('').waveform.zoom);
});

test('Enter opens the typed entry and moves focus to it', () => {
	installCanvasFakes();

	const { control, waveform } = mountWaveform('max="300" value="100"');
	const entry = waveform.querySelector<HTMLInputElement>('.pzm-waveform-entry');

	control.focus();
	pressKey(control, 'Enter');

	expect(entry?.hidden).toBe(false);
	expect(document.activeElement).toBe(entry);
});

test('with reduced-motion="scroll" the playhead stays centered under reduced motion', () => {
	const { flushFrames } = installCanvasFakes({ isReducedMotion: true });
	const { control, waveform } = mountWaveform(
		'max="300" reduced-motion="scroll" step="0" value="13.9"',
	);

	flushFrames();
	expect(playheadAt(control)).toBeCloseTo(50, 6);

	waveform.reducedMotion = 'page';
	flushFrames();
	expect(playheadAt(control)).toBeCloseTo((6.9 / 7) * 100, 6);
});

test('the current marker follows the value while no frame paints', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="300" step="0" value="10"');
	const seen: Array<string | undefined> = [];

	document.body.addEventListener('pzm-marker', () => {
		seen.push(waveform.currentMarker?.label);
	});
	waveform.markers = [
		{ label: 'Second', start: 120 },
		{ label: 'First', start: 30 },
	];
	flushFrames();
	FakeIntersectionObserver.instances.at(-1)?.report(false);
	waveform.value = 90;
	flushFrames();
	waveform.value = 200;
	waveform.markers = [{ label: 'Late', start: 150 }];

	expect(seen).toEqual(['First', 'Second', 'Late']);
});

test('a waveform that opens out of view reports the marker it starts on', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="300" step="0" value="40"');

	FakeIntersectionObserver.instances.at(-1)?.report(false);
	flushFrames();
	waveform.markers = [{ label: 'First', start: 30 }];

	expect(waveform.currentMarker?.label).toBe('First');
});

function countPaints(waveform: PzmWaveform): () => number {
	const context = waveform.querySelector('canvas')?.getContext('2d');
	assert(context, 'The waveform has no canvas context');

	const cleared = vi.spyOn(context, 'clearRect');

	return () => cleared.mock.calls.length;
}

test('a request that settles paints the peaks that landed, empties the pending state and asks again', async () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" step="0" value="150"');
	const { promise, resolve: land } = Promise.withResolvers<undefined>();
	const source: PeaksSource = {
		pending: () => (source.peaks ? [] : [[149, 151]]),
		request: vi.fn(() => (source.peaks ? undefined : promise)),
	};
	const states = (): [boolean, boolean] => [
		control.dataset.pzmEmpty !== undefined,
		control.dataset.pzmPending !== undefined,
	];

	waveform.source = source;
	for (let frame = 0; frame < 3; frame += 1) flushFrames();
	expect(states()).toEqual([true, true]);
	expect(source.request).toHaveBeenCalledOnce();

	source.peaks = { fullScale: 1, pairsPerSecond: 10, samples: new Float32Array(8) };
	land(undefined);
	await vi.waitFor(() => {
		flushFrames();
		expect(states()).toEqual([false, false]);
	});
	expect(source.request).toHaveBeenCalledTimes(2);
});

test('a tint asked for by the stylesheet warns once while the bands miss their medians', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="300" step="0" value="100"');
	const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
	const mediansWarnings = (): Array<string> =>
		warn.mock.calls
			.map(([message]) => String(message))
			.filter((message) => message.includes('bands.medians'));
	const canvas = waveform.querySelector('canvas');
	assert(canvas, 'The waveform drew no canvas');

	waveform.source = staticPeaks({
		bands: { bandCount: 2, framesPerSecond: 10, levels: new Uint8Array(6000) },
	});
	for (let frame = 0; frame < 4; frame += 1) flushFrames();
	canvas.style.setProperty('--_pzm-waveform-tint-hue', 'spectral');
	canvas.dispatchEvent(new Event('transitionrun'));
	for (let frame = 0; frame < 4; frame += 1) flushFrames();
	expect(mediansWarnings()).toEqual(['<pzm-waveform> draws untinted until `bands.medians` is set']);

	waveform.source = staticPeaks({
		bands: { bandCount: 2, framesPerSecond: 10, levels: new Uint8Array(6000), medians: [9, 9] },
	});
	for (let frame = 0; frame < 4; frame += 1) flushFrames();
	expect(mediansWarnings()).toHaveLength(1);
});

test('the same source written again with medians added in place draw the tint', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="300" step="0" value="100"');
	const canvas = waveform.querySelector('canvas');
	const context = canvas?.getContext('2d');
	assert(canvas && context, 'The waveform drew no canvas');

	const bands: WaveformBands = { bandCount: 2, framesPerSecond: 10, levels: new Uint8Array(6000) };
	const source = staticPeaks({ bands });

	const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
	canvas.style.setProperty('--_pzm-waveform-tint-hue', 'spectral');
	canvas.dispatchEvent(new Event('transitionrun'));
	waveform.source = source;
	for (let frame = 0; frame < 4; frame += 1) flushFrames();

	// The palette is read by painting a pixel, only once a tint can draw
	const readPixels = vi.spyOn(context, 'getImageData');

	bands.medians = [9, 9];
	waveform.source = source;
	for (let frame = 0; frame < 4; frame += 1) flushFrames();
	expect(readPixels).toHaveBeenCalled();
	expect(warn.mock.calls).toEqual([['<pzm-waveform> draws untinted until `bands.medians` is set']]);
});

test('a new zoom-min, zoom-max or zoom-steps repaints, since a pair of smoothing times reads them', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="300" step="0" value="100"');
	const paints = countPaints(waveform);

	flushFrames();
	waveform.zoomMin = 40;
	flushFrames();
	expect(paints()).toBe(2);

	waveform.zoomMax = 200;
	flushFrames();
	expect(paints()).toBe(3);

	waveform.zoomSteps = [20, 45, 160];
	flushFrames();
	expect(paints()).toBe(4);
});

test('the pending state follows a region in the window, is off with none there or with hide-pending, and waits out pending-delay', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="300" step="0" value="150"');
	const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
	const isPending = (): boolean => waveform.querySelector(':scope > [data-pzm-pending]') !== null;

	const drawPending = (span: [number, number]): void => {
		waveform.source = staticPeaks({ pending: [span] });
		flushFrames();
		flushFrames();
	};

	drawPending([149, 151]);
	expect(isPending()).toBe(true);

	waveform.hidePending = true;
	flushFrames();
	expect(isPending()).toBe(false);

	waveform.hidePending = false;
	flushFrames();
	expect(isPending()).toBe(true);

	drawPending([170, 180]);
	expect(isPending()).toBe(false);

	waveform.pendingDelay = 300;
	drawPending([149, 152]);
	expect(isPending()).toBe(false);

	now.mockReturnValue(1300);
	flushFrames();
	expect(isPending()).toBe(true);
});

function zoomEvents(waveform: PzmWaveform): Array<number> {
	const zooms: Array<number> = [];

	document.body.addEventListener('pzm-zoom', () => {
		zooms.push(waveform.zoom);
	});

	return zooms;
}

test('a ctrl wheel zooms, is cancelled and fires pzm-zoom; a write to zoom fires nothing', () => {
	const { control, waveform } = mountWaveform('zoomable zoom="60"');
	const zooms = zoomEvents(waveform);
	const wheel = wheelAt(control, { ctrlKey: true, deltaY: -10 });

	expect(wheel.defaultPrevented).toBe(true);
	expect(zooms).toEqual([66.31]);

	waveform.zoom = 90;
	waveform.setAttribute('zoom', '100');
	expect(zooms).toHaveLength(1);
});

test('a ctrl wheel is left to the page while zoomable is off, and zooms once it is back', () => {
	const { control, waveform } = mountWaveform('zoomable zoom="60"');
	const zooms = zoomEvents(waveform);

	waveform.zoomable = false;
	expect(wheelAt(control, { ctrlKey: true, deltaY: -10 }).defaultPrevented).toBe(false);
	expect(waveform.zoom).toBe(60);
	expect(zooms).toEqual([]);

	waveform.zoomable = true;
	wheelAt(control, { deltaY: -10, metaKey: true });
	expect(zooms).toEqual([66.31]);
});

test('wheel-zoom lets a plain wheel zoom, and the page has it back once the attribute goes', () => {
	const { control, waveform } = mountWaveform('wheel-zoom zoomable zoom="60"');
	const zooms = zoomEvents(waveform);

	expect(wheelAt(control, { deltaY: -10 }).defaultPrevented).toBe(true);
	expect(zooms).toEqual([66.31]);

	waveform.wheelZoom = false;
	expect(wheelAt(control, { deltaY: -10 }).defaultPrevented).toBe(false);
	expect(zooms).toHaveLength(1);
});

test('a gesture stops at zoom-min and zoom-max, fires nothing once there, and brings a written zoom back inside', () => {
	const { control, waveform } = mountWaveform('zoomable zoom="150" zoom-max="160" zoom-min="30"');
	const zooms = zoomEvents(waveform);

	wheelAt(control, { ctrlKey: true, deltaY: -100 });
	wheelAt(control, { ctrlKey: true, deltaY: -100 });
	expect(zooms).toEqual([160]);

	waveform.zoom = 12;
	expect(waveform.zoom).toBe(12);
	wheelAt(control, { ctrlKey: true, deltaY: 100 });
	expect(zooms).toEqual([160, 30]);
});

test.each([
	['zoom-min="-5"', [20, 280]],
	['zoom-min="400"', [400, 400]],
	['zoom-max="0" zoom-min="35"', [35, 280]],
	['zoom-steps="20 45 160"', [20, 160]],
	['zoom-steps="160 45 0 30"', [30, 160]],
	['zoom-steps="20 45 160" zoom-min="35" zoom-max="90"', [35, 90]],
	['zoom-steps="45"', [20, 280]],
])('with %s the bounds are %j', (attributes, bounds) => {
	const { waveform } = mountWaveform(attributes);

	expect([waveform.zoomMin, waveform.zoomMax]).toEqual(bounds);
});

test('+ and - step the zoom and come back, firing pzm-zoom each time', () => {
	const { control, waveform } = mountWaveform('zoomable zoom="60"');
	const zooms = zoomEvents(waveform);

	expect(pressKey(control, '+').defaultPrevented).toBe(true);
	pressKey(control, '-');
	pressKey(control, '-');
	pressKey(control, '=');
	expect(zooms).toEqual([77.04, 60, 46.73, 60]);
});

test('with zoom-steps the keys and stepZoom go to the next step, firing pzm-zoom, and canStepZoom says whether one would', () => {
	const { control, waveform } = mountWaveform('zoomable zoom="89.88" zoom-steps="45 70 105"');
	const zooms = zoomEvents(waveform);

	pressKey(control, '+');
	expect([waveform.canStepZoom(1), waveform.canStepZoom(-1)]).toEqual([false, true]);

	pressKey(control, '+');
	waveform.stepZoom(-1);
	pressKey(control, '-');
	waveform.stepZoom(-1);
	expect([waveform.canStepZoom(1), waveform.canStepZoom(-1)]).toEqual([true, false]);
	expect(zooms).toEqual([105, 70, 45]);
});

test('a step stops at a bound set inside the steps, and says so', () => {
	const { waveform } = mountWaveform('zoom="70" zoom-max="90" zoom-steps="45 70 105"');

	waveform.stepZoom(1);
	expect(waveform.zoom).toBe(90);
	expect(waveform.canStepZoom(1)).toBe(false);
});

test('source and zoomSteps set before the tag upgrades take effect', () => {
	installCanvasFakes();
	document.body.innerHTML = '<pzm-late-wave></pzm-late-wave>';

	const late = document.querySelector<PzmWaveform>('pzm-late-wave');
	assert(late, 'The element was not parsed');

	late.source = staticPeaks({ peaks: { pairsPerSecond: 10, samples: new Int8Array(8) } });
	late.zoomSteps = [30, 60];
	customElements.define('pzm-late-wave', class extends PzmWaveform {});

	expect(late.querySelector('.pzm-waveform')?.hasAttribute('data-pzm-empty')).toBe(false);
	expect([late.zoomMin, late.zoomMax]).toEqual([30, 60]);
});

test('stepZoom takes the key factor without zoom-steps', () => {
	const { waveform } = mountWaveform('zoom="60"');

	waveform.stepZoom(1);
	expect(waveform.zoom).toBe(77.04);
});

test('a second finger puts the scrub back with no change, and the pinch follows the fingers from where they are', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" step="0" value="100" zoom="60" zoomable');
	const events = recordEvents(document.body);
	const zooms = zoomEvents(waveform);

	flushFrames();
	touchAt(control, 'pointerdown', [1, 200]);
	touchAt(control, 'pointermove', [1, 140]);
	expect(waveform.value).toBeCloseTo(101, 9);

	touchAt(control, 'pointerdown', [2, 240]);
	expect(waveform.value).toBe(100);
	expect(waveform.dragging).toBe(false);

	touchAt(control, 'pointermove', [2, 290]);
	expect(zooms).toEqual([90]);

	touchAt(control, 'pointermove', [1, 215]);
	expect(zooms).toEqual([90, 45]);

	touchAt(control, 'pointerup', [1, 215]);
	touchAt(control, 'pointerup', [2, 290]);
	expect(waveform.value).toBe(100);
	expect(events).not.toContain('change');
});

test('with no formatter set, a waveform shows, types and speaks a clock', () => {
	installCanvasFakes();
	document.body.lang = 'en';

	const { control, waveform } = mountWaveform('max="300" step="0" value="83.47"');
	const entry = control.querySelector('input');
	assert(entry, 'The waveform has no entry');

	pressKey(control, 'Enter');
	entry.value = '2:05';
	pressKey(entry, 'Enter');

	expect(waveform.value).toBe(125);
	expect(waveform.valueText).toBe('2:05');
	expect(control.getAttribute('aria-valuetext')).toBe('2 minutes, 5 seconds');
	document.body.removeAttribute('lang');
});

function arrowRight(control: HTMLElement, type: string, isRepeat: boolean): void {
	control.dispatchEvent(
		new KeyboardEvent(type, {
			bubbles: true,
			cancelable: true,
			key: 'ArrowRight',
			repeat: isRepeat,
		}),
	);
}

test('a repeating key scrubs: input alone on each repeat, then one change on keyup', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" key-step="5" value="100"');
	const events = recordEvents(document.body);

	flushFrames();
	arrowRight(control, 'keydown', false);
	arrowRight(control, 'keydown', true);
	arrowRight(control, 'keydown', true);
	expect(events).toEqual(['input', 'change', 'input', 'input']);

	arrowRight(control, 'keyup', false);
	expect(events).toEqual(['input', 'change', 'input', 'input', 'change']);
	expect(waveform.value).toBe(115);
});

test('a key scrub draws the playhead at the scrubbed value and the ghost where playback is', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" key-step="0.5" step="0" value="100"');
	const ghost = control.querySelector<HTMLElement>('.pzm-waveform-ghost');

	waveform.markers = [{ label: 'Drop', start: 100.3 }];
	flushFrames();
	expect(waveform.currentMarker).toBeUndefined();

	arrowRight(control, 'keydown', true);
	flushFrames();
	expect(waveform.currentMarker?.label).toBe('Drop');
	expect(playheadAt(control)).toBe(50);
	expect(ghost?.hidden).toBe(false);

	arrowRight(control, 'keyup', false);
	flushFrames();
	expect(ghost?.hidden).toBe(true);
});

test('clientXOf places a time on the drawn window, past its edges, and clamps the time to the bounds', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('min="30" max="300" step="0" value="100"');

	boxCanvas(control);
	flushFrames();

	expect(waveform.clientXOf(102)).toBeCloseTo(425, 9);
	expect(waveform.clientXOf(110)).toBeCloseTo(985, 9);
	expect(waveform.clientXOf(0)).toBeCloseTo(-4615, 9);
});

test('clientXOf holds to the picture until a frame draws a written zoom', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" step="0" value="100"');

	boxCanvas(control);
	flushFrames();
	waveform.zoom = 140;
	expect(waveform.clientXOf(102)).toBeCloseTo(425, 9);

	flushFrames();
	expect(waveform.clientXOf(102)).toBeCloseTo(565, 9);
});

test('clientXOf follows a paged window, and a drag that carries the page with it', () => {
	const { flushFrames } = installCanvasFakes({ isReducedMotion: true });
	const { control, waveform } = mountWaveform('max="300" step="0" value="13.9"');

	boxCanvas(control);
	flushFrames();
	expect(waveform.clientXOf(13.9)).toBeCloseTo(523, 9);
	expect(waveform.clientXOf(7)).toBeCloseTo(40, 9);

	pointerAt(control, 'pointerdown', { clientX: 200 });
	pointerAt(control, 'pointermove', { clientX: 340 });
	flushFrames();

	expect(waveform.value).toBeCloseTo(11.9, 9);
	expect(waveform.clientXOf(11.9)).toBeCloseTo(523, 9);
	expect(waveform.clientXOf(7)).toBeCloseTo(180, 9);
});

test('valueFromPoint reads the drawn page, so the same x a page later is a time a page later', () => {
	const { flushFrames } = installCanvasFakes({ isReducedMotion: true });
	const { control, waveform } = mountWaveform('min="2" max="300" step="0" value="13.9"');

	boxCanvas(control);
	flushFrames();
	expect(waveform.valueFromPoint(250, 48)).toBeCloseTo(10, 9);
	expect(waveform.clientXOf(waveform.valueFromPoint(333, 48))).toBeCloseTo(333, 9);

	waveform.value = 20.9;
	flushFrames();
	expect(waveform.valueFromPoint(250, 48)).toBeCloseTo(17, 9);
	expect(waveform.valueFromPoint(-99_999, 48)).toBe(2);
});

function labelsFrom(waveform: PzmWaveform, clientX: number, clientY: number): Array<unknown> {
	return waveform.markersFromPoint(clientX, clientY).map(({ label }) => label);
}

test('markersFromPoint names the marker whose line is under the point, on the page that is drawn', () => {
	const { flushFrames } = installCanvasFakes({ isReducedMotion: true });
	const { control, waveform } = mountWaveform('max="300" step="0" value="13.9"');

	boxCanvas(control);
	waveform.markers = [
		{ label: 'This page', start: 10 },
		{ label: 'Next page', start: 17 },
	];
	flushFrames();

	expect(labelsFrom(waveform, 250, 48)).toEqual(['This page']);
	expect(labelsFrom(waveform, 254, 48)).toEqual(['This page']);
	expect(labelsFrom(waveform, 255, 48)).toEqual([]);
	expect(labelsFrom(waveform, 250, 97)).toEqual([]);

	waveform.value = 20.9;
	flushFrames();
	expect(labelsFrom(waveform, 250, 48)).toEqual(['Next page']);
});

test('markersFromPoint finds a region at its start line, nearest first, and not inside its span', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="300" step="0" value="100"');

	boxCanvas(control);
	waveform.markers = [
		{ end: 104, label: 'Loop', start: 100 },
		{ label: 'Near', start: 100.02 },
		{ label: 'Nearer', start: 100.05 },
	];
	flushFrames();

	expect(labelsFrom(waveform, 289, 10)).toEqual(['Nearer', 'Near', 'Loop']);
	expect(labelsFrom(waveform, 355, 10)).toEqual([]);
});

test('a marker outside min and max is neither painted nor found, where it once drew at the bound', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="102" step="0" value="100"');
	const context = waveform.querySelector('canvas')?.getContext('2d');
	assert(context, 'The waveform has no canvas context');

	const filled = vi.spyOn(context, 'fillRect');

	boxCanvas(control);
	waveform.markers = [{ label: 'Past the end', start: 103 }];
	flushFrames();

	const linesInView = filled.mock.calls
		.filter(([x, , width, height]) => x > 0 && width === 1 && height === 96)
		.map(([x]) => x);

	expect(linesInView).toEqual([384.5]);
	expect(labelsFrom(waveform, 425, 10)).toEqual([]);

	waveform.value = 102;
	expect(waveform.currentMarker).toBeUndefined();
});

test('an adjacent wave asks for its peaks in its own time, for the part of the reach it covers', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('min="10" max="112" step="0" value="110"');
	const asked: Record<'next' | 'previous', Array<[number, number]>> = { next: [], previous: [] };

	waveform.nextWave = {
		durationSeconds: 60,
		source: {
			...staticPeaks(),
			request: (from, to) => {
				asked.next.push([from, to]);
			},
		},
	};
	waveform.previousWave = {
		durationSeconds: 60,
		source: {
			...staticPeaks(),
			request: (from, to) => {
				asked.previous.push([from, to]);
			},
		},
	};
	flushFrames();
	expect(asked).toEqual({ next: [[0, 31.5]], previous: [] });

	waveform.value = 12;
	flushFrames();
	expect(asked.previous).toEqual([[51.5, 60]]);
});

test('a next wave drops markers past its length, and the hatching starts at its end', () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="102" step="0" value="100"');
	const context = waveform.querySelector('canvas')?.getContext('2d');
	assert(context, 'The waveform has no canvas context');

	const filled = vi.spyOn(context, 'fillRect');
	const rects = vi.spyOn(context, 'rect');

	waveform.nextWave = {
		durationSeconds: 1,
		markers: [
			{ label: 'Inside', start: 0.5 },
			{ label: 'Past the end', start: 1.2 },
		],
	};
	flushFrames();

	const linesInView = filled.mock.calls
		.filter(([x, , width, height]) => x > 0 && width === 1 && height === 96)
		.map(([x]) => x);

	expect(linesInView).toEqual([384.5, 454.5, 419.5]);
	expect(rects.mock.calls.at(-1)).toEqual([455, 0, 35, 96]);
});

test('an adjacent wave takes no input: its markers are never pressed or current, and a seek stops at the range', () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('max="102" step="0" value="100"');

	boxCanvas(control);
	waveform.nextWave = { durationSeconds: 60, markers: [{ label: 'Next', start: 0 }] };
	flushFrames();

	expect(labelsFrom(waveform, 425, 10)).toEqual([]);
	expect(waveform.valueFromPoint(500, 10)).toBe(102);

	waveform.value = 102;
	expect(waveform.currentMarker).toBeUndefined();
});

test("an adjacent wave's pending span paints without setting the waveform's pending state", () => {
	const { flushFrames } = installCanvasFakes();
	const { waveform } = mountWaveform('max="102" step="0" value="101"');
	const context = waveform.querySelector('canvas')?.getContext('2d');
	assert(context, 'The waveform has no canvas context');

	const lines = vi.spyOn(context, 'lineTo');
	const isPending = (): boolean => waveform.querySelector(':scope > [data-pzm-pending]') !== null;

	flushFrames();
	lines.mockClear();
	waveform.nextWave = { durationSeconds: 60, source: staticPeaks({ pending: [[0, 60]] }) };
	flushFrames();
	flushFrames();

	const xs = lines.mock.calls.map(([x]) => x);

	expect(isPending()).toBe(false);
	expect(xs.length).toBeGreaterThan(0);
	expect(Math.min(...xs)).toBeGreaterThanOrEqual(314.5);
});

test("a previous wave's label moves when only its length changes", async () => {
	const { flushFrames } = installCanvasFakes();
	const { control, waveform } = mountWaveform('min="10" max="112" step="0" value="12"');
	const markers = [{ label: 'Previous', start: 59 }];

	vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
		new DOMRect(0, 0, 60, 10),
	);

	async function labelX(): Promise<number> {
		await Promise.resolve();
		flushFrames();

		const label = control.querySelector<HTMLElement>('.pzm-waveform-label:not([hidden])');

		return Number(label?.style.translate.replace('px', ''));
	}

	waveform.previousWave = { durationSeconds: 60, markers };
	expect(await labelX()).toBe(35);

	waveform.previousWave = { durationSeconds: 59, markers };
	expect(await labelX()).toBe(105);
});
