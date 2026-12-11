import { afterEach, assert, describe, expect, test, vi } from 'vitest';

import '#define/waveform.ts';
import '#define/wavestrip.ts';

import { FakeResizeObserver, installCanvasFakes } from './canvas-fakes.ts';

afterEach(() => {
	document.body.replaceChildren();
});

function mountWaves(): Array<HTMLCanvasElement> {
	document.body.innerHTML = [
		'<pzm-waveform max="300"></pzm-waveform>',
		'<pzm-waveform max="300"></pzm-waveform>',
		'<pzm-wavestrip max="300"></pzm-wavestrip>',
	].join('');
	for (const observer of FakeResizeObserver.instances) observer.report([300, 48], [300, 48]);
	// Without bars the strip stops before it reads the tint
	const strip = document.querySelector('pzm-wavestrip');

	if (strip) strip.peaks = [0.5, 0.8];

	return [...document.querySelectorAll('canvas')];
}

function askTint(canvases: Array<HTMLCanvasElement>): void {
	for (const canvas of canvases) {
		const tag = canvas.closest('pzm-waveform') ? 'waveform' : 'wavestrip';

		canvas.style.setProperty(`--_pzm-${tag}-tint-hue`, 'spectral');
		canvas.dispatchEvent(new Event('transitionrun'));
	}
}

// Modules load once per file, so the test that installs the tint has to stay last
describe('the tint slot', { shuffle: false }, () => {
	test('a tint asked for without its import warns once per tag, and an untinted wave not at all', () => {
		const { flushFrames } = installCanvasFakes();
		const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
		const canvases = mountWaves();
		const tintWarnings = (): Array<string> =>
			warn.mock.calls
				.map(([message]) => String(message))
				.filter((message) => message.includes('tint'));

		for (let frame = 0; frame < 4; frame += 1) flushFrames();
		expect(tintWarnings()).toEqual([]);

		askTint(canvases);
		for (let frame = 0; frame < 4; frame += 1) flushFrames();
		expect(tintWarnings()).toEqual([
			'<pzm-waveform> draws two-tone until @xsynaptic/plazmoid-ui/define/wave-tint is imported',
			'<pzm-wavestrip> draws two-tone until @xsynaptic/plazmoid-ui/define/wave-tint is imported',
		]);
	});

	test('importing the tint repaints the wave controls already on the page', async () => {
		const { flushFrames } = installCanvasFakes();
		const canvases = mountWaves();

		askTint(canvases);
		for (let frame = 0; frame < 4; frame += 1) flushFrames();

		const context = canvases[0]?.getContext('2d');
		assert(context, 'The waves have no canvas context');

		const cleared = vi.spyOn(context, 'clearRect');

		flushFrames();
		expect(cleared).not.toHaveBeenCalled();

		await import('#define/wave-tint.ts');
		flushFrames();
		// The fakes share one context, so each wave's paint clears it once
		expect(cleared).toHaveBeenCalledTimes(canvases.length);
	});
});
