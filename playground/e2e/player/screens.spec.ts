import type { Locator, Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { columnsViewport, openOverlay, phoneViewport, regions } from './surfaces.ts';
import { expect, test } from './test.ts';

test.skip(({ isMobile }) => isMobile, 'The mini layout draws no track box');

interface StripBox {
	height: number;
	isolation: string;
	padding: string;
	waveHeight: number;
}

function readStrip(strip: Locator): Promise<StripBox> {
	return strip.evaluate((element) => {
		const wave = element.querySelector('.pzm-wavestrip');
		if (!wave) throw new Error('The strip has no wavestrip');

		const style = getComputedStyle(element);

		return {
			height: element.getBoundingClientRect().height,
			isolation: style.isolation,
			padding: style.padding,
			waveHeight: wave.getBoundingClientRect().height,
		};
	});
}

async function openPlaying(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Play long' }).click();
	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();
}

test("the bar's track box keeps the player's font, and a page's own screen keeps the page's glass", async ({
	harness,
	page,
}) => {
	const { bar } = regions(page);

	await page.setViewportSize(columnsViewport);
	await harness.open();

	const fonts = await bar.locator('.pzm-track').evaluate((track) => ({
		bar: getComputedStyle(track.closest('.pzm-bar') ?? track).fontFamily,
		track: getComputedStyle(track).fontFamily,
	}));
	const glass = await page.evaluate(() => {
		const screen = document.createElement('div');

		screen.className = 'pzm-screen';
		document.body.style.setProperty('--pzm-glass', 'rgb(1 2 3)');
		document.body.append(screen);

		const value = getComputedStyle(screen).getPropertyValue('--pzm-glass');

		screen.remove();

		return value;
	});

	expect(fonts.track).toBe(fonts.bar);
	expect(glass).toBe('rgb(1 2 3)');
});

test("the bar's strip ends inside its grid, plain or in a screen, with stock or taller caps", async ({
	harness,
	page,
}) => {
	const { bar } = regions(page);
	const readOverflow = (): Promise<{ bottom: number; top: number }> =>
		bar.locator('.pzm-bar-grid').evaluate((grid) => {
			const strip = grid.querySelector('.pzm-progress-strip');
			if (!strip) throw new Error('The bar has no strip');

			const outer = grid.getBoundingClientRect();
			const inner = strip.getBoundingClientRect();

			return { bottom: inner.bottom - outer.bottom, top: outer.top - inner.top };
		});

	await page.setViewportSize(columnsViewport);

	for (const query of [{}, { stripScreen: 1 }]) {
		await harness.open({ query });

		for (const primary of ['36', '56']) {
			await page.locator('pzm-root').evaluate((root, size) => {
				if (root instanceof HTMLElement) root.style.setProperty('--pzm-button-px-primary', size);
			}, primary);

			const overflow = await readOverflow();

			expect(overflow.bottom).toBeLessThanOrEqual(0.5);
			expect(overflow.top).toBeLessThanOrEqual(0.5);
		}
	}
});

test("a screened strip's overlay row grows by its padding and edge, so its wavestrip keeps the plain strip's height", async ({
	harness,
	page,
}) => {
	const { bar, overlay } = regions(page);

	for (const viewport of [columnsViewport, phoneViewport]) {
		await page.setViewportSize(viewport);

		await harness.open();
		await openPlaying(page);
		await openOverlay(page);

		const plain = await readStrip(overlay.locator('.pzm-progress-strip'));

		await harness.open({ query: { stripScreen: 1 } });
		await openPlaying(page);
		await openOverlay(page);

		const screened = await readStrip(overlay.locator('.pzm-progress-strip'));

		expect(plain.isolation).toBe('auto');
		expect(plain.padding).toBe('0px');
		expect(screened.isolation).toBe('isolate');
		expect(screened.padding).toBe('4px');
		expect(screened.waveHeight).toBeCloseTo(plain.waveHeight, 0);
		expect(screened.height).toBeCloseTo(plain.height + 10, 0);

		await page.locator('pzm-root').evaluate((root) => {
			if (root instanceof HTMLElement) root.style.setProperty('--pzm-glass-edge-width', '0');
		});

		const edgeless = await readStrip(overlay.locator('.pzm-progress-strip'));

		expect(edgeless.waveHeight).toBeCloseTo(plain.waveHeight, 0);
		expect(edgeless.height).toBeCloseTo(plain.height + 8, 0);

		if (viewport !== columnsViewport) continue;

		const barStrip = await readStrip(bar.locator('.pzm-bar-grid .pzm-progress-strip'));

		expect(barStrip.waveHeight).toBeCloseTo(barStrip.height - 8, 0);
	}
});

test("a screened strip's cue label draws over the bar's controls, on the popover's colour", async ({
	harness,
	page,
}) => {
	const { bar } = regions(page);
	const label = bar.locator('.pzm-bar-grid .pzm-cue-label');

	await page.setViewportSize(columnsViewport);
	await harness.open({ query: { stripScreen: 1 } });
	await openPlaying(page);
	await page.locator('pzm-root').evaluate((root) => {
		if (!(root instanceof HTMLElement)) throw new TypeError('The page has no root');

		root.style.setProperty('--pzm-popover', 'rgb(4 5 6)');
		root.style.setProperty('--pzm-screen-glass', 'rgb(1 2 3)');
	});

	const dial = await bar.locator('.pzm-bar-grid .pzm-volume .pzm-dial').boundingBox();
	const strip = await bar.locator('.pzm-bar-grid .pzm-progress-strip').boundingBox();
	if (!dial || !strip) throw new Error('The bar has no volume or no strip');

	await page.mouse.move(dial.x + dial.width, strip.y + strip.height / 2);
	await expect(label).toBeVisible();

	const shown = await label.evaluate((element, control) => {
		if (!(element instanceof HTMLElement)) throw new TypeError('The label is not an element');

		element.dataset.above = '';
		element.style.pointerEvents = 'auto';
		element.style.setProperty('--_pzm-cue-y', '0px');

		const { left, right, top } = element.getBoundingClientRect();
		const x = (Math.max(left, control.x) + Math.min(right, control.x + control.width)) / 2;
		const bottom = control.y + control.height;

		return {
			colour: getComputedStyle(element).backgroundColor,
			isOnTop: element.contains(document.elementFromPoint(x, (top + bottom) / 2)),
			overlap: bottom - top,
		};
	}, dial);

	expect(shown.overlap).toBeGreaterThan(2);
	expect(shown.isOnTop).toBe(true);
	expect(shown.colour).toBe('rgb(4, 5, 6)');
});

test('a screened overlay panel is flush: its waveform fills the glass inside the edge', async ({
	harness,
	page,
}) => {
	const { overlay } = regions(page);
	const panel = overlay.locator('.pzm-panel');

	await page.setViewportSize(columnsViewport);

	for (const isScreen of [false, true]) {
		await harness.open({ query: isScreen ? { panelScreen: 1, waveform: 1 } : { waveform: 1 } });
		await openPlaying(page);
		await openOverlay(page);
		await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));
		await expect(panel.locator('canvas').first()).toBeVisible();

		const box = await panel.evaluate((element) => {
			const canvas = element.querySelector('.pzm-waveform');
			if (!canvas) throw new Error('The panel has no waveform');

			const style = getComputedStyle(element);

			return {
				canvasHeight: canvas.getBoundingClientRect().height,
				clientHeight: element.clientHeight,
				isolation: style.isolation,
				padding: style.padding,
			};
		});

		if (!isScreen) {
			expect(box.isolation).toBe('auto');
			continue;
		}

		expect(box.isolation).toBe('isolate');
		expect(box.padding).toBe('0px');
		expect(box.canvasHeight).toBeCloseTo(box.clientHeight, 0);
	}
});
