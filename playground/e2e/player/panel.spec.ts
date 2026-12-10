import type { Page } from '@playwright/test';
import type { PzmWaveform } from '@xsynaptic/plazmoid-ui';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { expect, test } from './test.ts';

// The placeholder animates otherwise, and its frames ask again whether or not the promise settles
test.use({ reducedMotion: 'reduce' });

async function openPausedPanel(page: Page, isMobile: boolean): Promise<void> {
	await page.getByRole('button', { name: 'Play long' }).click();
	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();
	if (isMobile) await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
	await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));
}

function readPanelColour(page: Page): Promise<Array<number>> {
	return page.locator('pzm-waveform:has(:visible) canvas').evaluate((canvas) => {
		if (!(canvas instanceof HTMLCanvasElement)) throw new TypeError('The panel has no canvas');

		const context = canvas.getContext('2d');
		if (!context) throw new Error('The panel canvas has no 2D context');

		const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
		const pixelCount = data.length / 4;
		let red = 0;
		let green = 0;
		let blue = 0;

		for (let offset = 0; offset < data.length; offset += 4) {
			red += data[offset] ?? 0;
			green += data[offset + 1] ?? 0;
			blue += data[offset + 2] ?? 0;
		}

		return [red / pixelCount, green / pixelCount, blue / pixelCount];
	});
}

// Two equal reads in a row, so a change after it comes from what the spec did next
async function readSettledPanelColour(page: Page): Promise<Array<number>> {
	let previous = await readPanelColour(page);

	await expect
		.poll(async () => {
			const current = await readPanelColour(page);
			const isSettled = current.every((channel, index) => channel === previous[index]);

			previous = current;

			return isSettled;
		})
		.toBe(true);

	return previous;
}

function setWaveformTheme(page: Page, theme: string): Promise<void> {
	return page.evaluate((name) => {
		window.playerPage?.view.getState().setWaveformTheme(name);
	}, theme);
}

function readZoom(page: Page): Promise<number | undefined> {
	return page.evaluate(() => window.playerPage?.view.getState().panelPxPerSecond);
}

test('a paused panel asks again for a chunk that failed, and paints it with no input', async ({
	consoleGuard,
	harness,
	isMobile,
	page,
}) => {
	const waveform = page.locator('pzm-waveform:has(:visible)');
	const isPending = () =>
		waveform.evaluate((element) => element.querySelector('[data-pzm-pending]') !== null);
	let chunkRequests = 0;

	consoleGuard.allow(
		/Failed to load resource/,
		/due to access control checks/,
		/Cross-Origin Request Blocked/,
	);

	await page.route(/\.wavedata\?/, async (route) => {
		if (route.request().method() !== 'GET') {
			await route.continue();
			return;
		}

		chunkRequests += 1;

		if (chunkRequests === 1) await route.abort();
		else await route.continue();
	});

	await harness.open({ query: { waveform: 1 } });
	await openPausedPanel(page, isMobile);

	await expect.poll(isPending).toBe(true);
	expect(chunkRequests).toBe(1);
	await expect(waveform).not.toHaveJSProperty('pending', []);

	await expect.poll(isPending, { timeout: 10_000 }).toBe(false);
	expect(chunkRequests).toBe(2);
	await expect(waveform).toHaveJSProperty('pending', []);
	expect(await harness.read()).toMatchObject({ isPaused: true });
});

test('the zoom keys and the wheel set the panel scale', async ({ harness, isMobile, page }) => {
	const control = page.locator('pzm-waveform:has(:visible)').getByRole('slider');

	await harness.open({ query: { waveform: 1 } });
	await openPausedPanel(page, isMobile);

	await control.focus();
	await page.keyboard.press('+');
	await expect.poll(() => readZoom(page)).toBe(89.88);

	await page.keyboard.press('-');
	await page.keyboard.press('-');
	await expect.poll(() => readZoom(page)).toBe(54.52);

	// Playwright has no wheel in mobile WebKit
	if (!isMobile) {
		await control.hover();
		await page.mouse.wheel(0, -100);
		await expect.poll(() => readZoom(page)).toBeGreaterThan(54.52);
	}
});

test('a two-finger pinch zooms the panel without seeking', async ({
	browserName,
	harness,
	isMobile,
	page,
}) => {
	test.skip(browserName !== 'chromium', 'Two touch points need the DevTools protocol');

	const control = page.locator('pzm-waveform:has(:visible)').getByRole('slider');
	const devtools = await page.context().newCDPSession(page);

	await harness.open({ query: { waveform: 1 } });
	await openPausedPanel(page, isMobile);

	const box = await control.boundingBox();
	if (!box) throw new Error('The waveform has no box');

	const y = box.y + box.height / 2;
	const middle = box.x + box.width / 2;
	const fingers = (spread: number) => [
		{ id: 1, x: middle - spread, y },
		{ id: 2, x: middle + spread, y },
	];
	const before = await harness.read();

	await devtools.send('Input.dispatchTouchEvent', {
		touchPoints: fingers(40).slice(0, 1),
		type: 'touchStart',
	});
	await devtools.send('Input.dispatchTouchEvent', { touchPoints: fingers(40), type: 'touchStart' });
	await devtools.send('Input.dispatchTouchEvent', { touchPoints: fingers(60), type: 'touchMove' });
	await devtools.send('Input.dispatchTouchEvent', { touchPoints: fingers(80), type: 'touchMove' });
	await devtools.send('Input.dispatchTouchEvent', { touchPoints: [], type: 'touchEnd' });

	await expect.poll(() => readZoom(page)).toBe(140);

	const after = await harness.read();

	expect(after.currentTimeSeconds).toBe(before.currentTimeSeconds);
});

test('a live panel takes the palette of a waveform theme, and keeps the theme through a reload', async ({
	harness,
	isMobile,
	page,
}) => {
	await harness.open({ query: { waveform: 1 } });
	await openPausedPanel(page, isMobile);
	await setWaveformTheme(page, 'ember');
	await expect(page.locator('pzm-waveform:has(:visible)')).toHaveJSProperty('pending', []);

	const ember = await readSettledPanelColour(page);

	await setWaveformTheme(page, 'frost');
	await expect.poll(() => readPanelColour(page)).not.toStrictEqual(ember);

	await page.reload();
	await harness.waitForBind();

	await expect(page.locator('pzm-root')).toHaveAttribute('data-waveform-theme', 'frost');
	expect(await page.evaluate(() => window.playerPage?.view.getState().waveformTheme)).toBe('frost');
});

for (const { cueStart, named } of [
	{ cueStart: 0, named: 'Cue Artist - Cue Title' },
	{ cueStart: 20, named: 'Fixture Artist - Long fixture' },
]) {
	test(`a cued track with its first cue at ${String(cueStart)} s names ${named} at the start`, async ({
		harness,
		isMobile,
		page,
	}) => {
		const waveform = page.locator('pzm-waveform:has(:visible)');

		await harness.open({ query: { cued: 1, cueStart, waveform: 1 } });
		await openPausedPanel(page, isMobile);
		await page.evaluate(() => window.playerPage?.store.getState().seek(0));

		await expect
			.poll(() => waveform.evaluate((element: PzmWaveform) => element.currentMarker?.label))
			.toBe(named);
		await expect(waveform.locator('xpath=..').locator('.pzm-panel-now')).toHaveText(named);
		expect(
			await waveform.evaluate(
				(element: PzmWaveform) => element.markers.filter(({ start }) => start === 0).length,
			),
		).toBe(1);
	});
}
