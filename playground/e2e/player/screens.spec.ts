import type { Locator, Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { stripAnchors, stripPopovers } from '../stripped.ts';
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

function readEdge(strip: Locator, surface: string): Promise<{ derived: string; edge: string }> {
	return strip.evaluate((element, colour) => {
		const probe = document.createElement('span');

		probe.style.color = `color-mix(in oklab, ${colour} 70%, #000)`;
		element.append(probe);

		const derived = getComputedStyle(probe).color;

		probe.remove();

		return { derived, edge: getComputedStyle(element).borderTopColor };
	}, surface);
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

test("the strip's readout hangs in its lane on the popover's colour, with the time alone in mono, plain or in a screen", async ({
	harness,
	page,
}) => {
	const { bar } = regions(page);
	const strip = bar.locator('.pzm-bar-grid .pzm-progress-strip');
	const readout = strip.locator('.pzm-wavestrip-readout');

	await page.setViewportSize(columnsViewport);
	for (const stripScreen of [undefined, 1]) {
		await harness.open({ query: { cued: 1, ...(stripScreen ? { stripScreen } : {}) } });
		await openPlaying(page);
		await page.locator('pzm-root').evaluate((root) => {
			if (!(root instanceof HTMLElement)) throw new TypeError('The page has no root');

			root.style.setProperty('--pzm-font-mono', 'Courier');
			root.style.setProperty('--pzm-popover', 'rgb(4 5 6)');
			root.style.setProperty('--pzm-screen-glass', 'rgb(1 2 3)');
		});

		const box = await strip.boundingBox();
		if (!box) throw new Error('The bar has no strip');

		await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
		await expect(readout).toBeVisible();
		await expect(readout).toHaveCSS('background-color', 'rgb(4, 5, 6)');
		await expect(readout.locator('.pzm-cue-time')).toHaveCSS('font-family', 'Courier');
		await expect(readout.locator('.pzm-cue-title')).not.toHaveCSS('font-family', 'Courier');

		const shown = await readout.boundingBox();
		const dot = await strip.locator('.pzm-wavestrip-marker').first().boundingBox();
		if (!shown || !dot) throw new Error('The strip has no readout or no dot');

		expect(shown.y).toBeGreaterThan(dot.y + dot.height);
		expect(shown.y - dot.y).toBeLessThan(shown.height);
	}
});

test("without the popover API a touch's readout draws over the bar's controls, plain or in a screen", async ({
	browserName,
	harness,
	page,
}) => {
	test.skip(browserName !== 'chromium', 'One engine stands in for the older ones');

	const { bar } = regions(page);
	const strip = bar.locator('.pzm-bar-grid .pzm-progress-strip');
	const readout = strip.locator('.pzm-wavestrip-readout');

	await page.addInitScript(stripAnchors);
	await page.addInitScript(stripPopovers);
	await page.setViewportSize(columnsViewport);
	for (const stripScreen of [undefined, 1]) {
		await harness.open({ query: { cued: 1, ...(stripScreen ? { stripScreen } : {}) } });
		await openPlaying(page);

		const dial = await bar.locator('.pzm-bar-grid .pzm-volume .pzm-dial').boundingBox();
		const box = await strip.boundingBox();
		if (!dial || !box) throw new Error('The bar has no volume or no strip');

		await strip.locator('canvas').dispatchEvent('pointerdown', {
			bubbles: true,
			buttons: 1,
			clientX: dial.x + dial.width / 2,
			clientY: box.y + box.height * 0.75,
			isPrimary: true,
			pointerId: 1,
			pointerType: 'touch',
		});
		await expect(readout).toBeVisible();

		const shown = await readout.evaluate((element, control) => {
			if (!(element instanceof HTMLElement)) throw new TypeError('The readout is no element');

			element.style.pointerEvents = 'auto';

			const { bottom, top } = element.getBoundingClientRect();
			const low = Math.min(bottom, control.y + control.height);
			const high = Math.max(top, control.y);
			const x = control.x + control.width / 2;

			return {
				isOnTop: element.contains(document.elementFromPoint(x, (low + high) / 2)),
				overlap: low - high,
			};
		}, dial);

		expect(shown.overlap).toBeGreaterThan(2);
		expect(shown.isOnTop).toBe(true);
	}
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

test("each screen's edge derives from its own surface until the root sets one for them all", async ({
	harness,
	page,
}) => {
	const { bar, overlay } = regions(page);
	const strips = [
		{ strip: bar.locator('.pzm-bar-grid .pzm-progress-strip'), surface: 'rgb(90 0 0)' },
		{ strip: overlay.locator('.pzm-progress-strip'), surface: 'rgb(0 0 90)' },
	];

	await page.setViewportSize(columnsViewport);
	await harness.open({ query: { stripScreen: 1 } });
	await openPlaying(page);
	await openOverlay(page);
	await page.locator('pzm-root').evaluate((root) => {
		root.style.setProperty('--pzm-surface', 'rgb(90 0 0)');
		root.style.setProperty('--pzm-overlay-surface', 'rgb(0 0 90)');
	});

	for (const { strip, surface } of strips) {
		const { derived, edge } = await readEdge(strip, surface);

		expect(edge).toBe(derived);
	}

	await page.locator('pzm-root').evaluate((root) => {
		root.style.setProperty('--pzm-screen-edge', 'rgb(1 2 3)');
	});

	for (const { strip } of strips) {
		await expect(strip).toHaveCSS('border-top-color', 'rgb(1, 2, 3)');
	}
});

test("a screen's corner shape leaves the panel's round buttons round", async ({
	browserName,
	harness,
	page,
}) => {
	test.skip(browserName !== 'chromium', 'Only Chromium draws `corner-shape`');

	const { overlay } = regions(page);
	const panel = overlay.locator('.pzm-panel');
	const button = panel.locator('.pzm-button-pill .pzm-button').first();

	await page.setViewportSize(columnsViewport);
	await harness.open({ query: { panelScreen: 1, waveform: 1 } });
	await openPlaying(page);
	await openOverlay(page);
	await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));
	await expect(button).toBeVisible();
	await panel.evaluate((element) => {
		if (!(element instanceof HTMLElement)) throw new TypeError('The panel is no element');

		element.style.setProperty('--pzm-corner-shape', 'superellipse(1.5)');
	});

	await expect(panel).toHaveCSS('corner-shape', 'superellipse(1.5)');
	await expect(button).toHaveCSS('corner-shape', 'superellipse(1)');
	await expect(button.locator('.pzm-button-cap')).toHaveCSS('corner-shape', 'superellipse(1)');
});
