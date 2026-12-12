import { expect, test } from '@playwright/test';

import { expectPixel, middleOf, paintedColour, pixelAt } from './canvas-probe.ts';
import { collectConsole } from './console-messages.ts';

const stop = 'oklch(0.7 0.12 150)';

// At DPR 2 the strip's default pitch is 6 device px a bar, the first 4 drawn
const pitch = 6;

test.use({ deviceScaleFactor: 2 });

const warnings = ['pzm-waveform', 'pzm-wavestrip'].map(
	(tag) => `<${tag}> draws two-tone until @xsynaptic/plazmoid-ui/define/wave-tint is imported`,
);

test('a per-control import draws two-tone and warns once per tag, and the tint imported later draws on both with no write', async ({
	page,
}) => {
	const messages = collectConsole(page);

	await page.goto('/fixtures/wave-tint/');

	const waveform = page.locator('pzm-waveform canvas');
	const wavestrip = page.locator('pzm-wavestrip canvas');

	await page.evaluate((palette) => {
		const levels = new Uint8Array(3000 * 2);

		for (let frame = 0; frame < 3000; frame += 1) levels.set([200, 100], frame * 2);

		const bands = { bandCount: 2, levels, medians: [150, 150], minDecibels: -48 };
		const form = document.querySelector('pzm-waveform');
		const strip = document.querySelector('pzm-wavestrip');
		if (!form || !strip) throw new Error('The fixture has no wave controls');

		for (const [host, tag] of [
			[form, 'waveform'],
			[strip, 'wavestrip'],
		] as const) {
			host.style.setProperty(`--pzm-${tag}-tint-palette`, palette);
			host.style.setProperty(`--pzm-${tag}-tint-hue`, 'spectral');
		}
		form.source = {
			bands: { ...bands, framesPerSecond: 10 },
			peaks: {
				pairsPerSecond: 10,
				samples: Int8Array.from({ length: 6000 }, (_sample, index) => (index % 2 ? 127 : -128)),
			},
			pending: () => [],
			request: () => [],
		};
		strip.peaks = Array.from({ length: 400 }, () => 1);
		strip.bands = bands;
	}, stop);

	await expect
		.poll(() => messages.toSorted((first, second) => first.localeCompare(second)))
		.toEqual(warnings);

	const formColumn = await middleOf(waveform);
	const stripColumn = Math.floor((await middleOf(wavestrip)) / pitch) * pitch + 1;
	const tint = await paintedColour(waveform, stop);

	for (const pixel of [
		await pixelAt(waveform, formColumn),
		await pixelAt(wavestrip, stripColumn),
	]) {
		expect(pixel?.[3]).toBe(255);
		expect(pixel?.slice(0, 3)).not.toEqual(tint.slice(0, 3));
	}

	await page.getByRole('button', { name: 'Import the tint' }).click();
	await expect(async () => {
		expectPixel(await pixelAt(waveform, formColumn), tint);
		expectPixel(await pixelAt(wavestrip, stripColumn), tint);
	}).toPass();
	expect(messages.toSorted((first, second) => first.localeCompare(second))).toEqual(warnings);
});
