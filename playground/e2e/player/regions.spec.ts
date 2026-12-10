import type { Locator, Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { columnsViewport, openOverlay, openTray, phoneViewport, regions } from './surfaces.ts';
import { expect, expectAdvancing, test } from './test.ts';

// Wide enough for the queue actions to sit in the tab header, too narrow for the columns layout
const headerActionsViewport = { height: 844, width: 480 };

async function box(locator: Locator) {
	const found = await locator.boundingBox();
	if (!found) throw new Error('The element has no box');

	return found;
}

async function openSheet(page: Page): Promise<Locator> {
	const { overlay, sheet } = regions(page);

	await openOverlay(page);
	await overlay.getByRole('button', { exact: true, name: defaultLabels.lists }).click();
	await expect(sheet).toBeVisible();
	await expect.poll(() => sheet.evaluate((element) => element.getAnimations().length)).toBe(0);

	return sheet;
}

// Measured from the header's end and middle, so a header grown by the wrap still compares
// `Math.round` gives -0 for a sliver below zero, which a strict comparison tells apart from 0
function round(value: number): number {
	return Math.round(value) + 0;
}

async function headerLayout(sheet: Locator) {
	const header = sheet.locator('.pzm-overlay-tabs > .pzm-header');
	const [headerBox, tablistBox, closeBox] = await Promise.all([
		box(header),
		box(header.getByRole('tablist')),
		box(header.getByRole('button', { exact: true, name: defaultLabels.close })),
	]);
	const middle = headerBox.y + headerBox.height / 2;

	return {
		closeFromEnd: round(headerBox.x + headerBox.width - closeBox.x),
		closeFromMiddle: round(closeBox.y + closeBox.height / 2 - middle),
		tablistFromMiddle: round(tablistBox.y + tablistBox.height / 2 - middle),
		tablistStart: round(tablistBox.x - headerBox.x),
	};
}

function readZoom(page: Page): Promise<number | undefined> {
	return page.evaluate(() => window.playerPage?.view.getState().panelPxPerSecond);
}

function queuedTrackIds(page: Page) {
	return page.evaluate(() =>
		window.playerPage?.store.getState().queue.map((track) => track.trackId),
	);
}

test('a long metadata cell leaves the title its share of the row, and joins the row name', async ({
	harness,
	page,
}) => {
	await page.setViewportSize(phoneViewport);
	await harness.open({ query: { regions: 1 } });
	await page.getByRole('button', { name: 'Queue both' }).click();

	const sheet = await openSheet(page);
	const pick = sheet.getByRole('button', { name: /^Short fixture.*128 · progressive/ });
	const cell = pick.locator('.pzm-row-metadata');
	const [pickBox, titleBox, cellBox] = await Promise.all([
		box(pick),
		box(pick.locator('.pzm-tray-title')),
		box(cell),
	]);

	await expect(sheet.getByRole('button', { name: /^Long fixture.*174$/ })).toBeVisible();
	expect(titleBox.width).toBeGreaterThanOrEqual(pickBox.width * 0.45);
	expect(cellBox.x + cellBox.width).toBeLessThanOrEqual(pickBox.x + pickBox.width + 1);
	expect(await cell.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
});

test("a cue's metadata joins its name in the tracklist", async ({ harness, page }) => {
	await page.setViewportSize(phoneViewport);
	await harness.open({ query: { cued: 1, regions: 1 } });
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	const sheet = await openSheet(page);

	await expect(sheet.getByRole('button', { name: /^.*Cue Title.*140$/ })).toBeVisible();
});

test('a wide site header wraps inside its group at the width the actions move up, leaving the tabs and Close where they were', async ({
	harness,
	page,
}) => {
	await page.setViewportSize(headerActionsViewport);
	await harness.open();
	await page.getByRole('button', { name: 'Queue both' }).click();

	const stock = await headerLayout(await openSheet(page));

	await page.evaluate(() => {
		localStorage.clear();
	});
	await harness.open({ query: { regions: 1 } });
	await page.getByRole('button', { name: 'Queue both' }).click();

	const sheet = await openSheet(page);
	const header = sheet.locator('.pzm-overlay-tabs > .pzm-header');

	// The header is drawn again for the sheet a microtask after it opens
	await expect.poll(() => headerLayout(sheet)).toStrictEqual(stock);

	const headerBox = await box(header);

	for (const name of [
		defaultLabels.shuffle,
		'Sort by tempo, slowest first',
		defaultLabels.clearQueue,
	]) {
		const controlBox = await box(header.getByRole('button', { exact: true, name }));

		expect(controlBox.x).toBeGreaterThanOrEqual(headerBox.x);
		expect(controlBox.x + controlBox.width).toBeLessThanOrEqual(headerBox.x + headerBox.width);
	}
});

test("a site's sort reorders the queue mid-play without reloading or pausing", async ({
	harness,
	page,
}) => {
	await page.setViewportSize(phoneViewport);
	await harness.open({ query: { regions: 1 } });
	await page.getByRole('button', { name: 'Play both from short' }).click();
	await expectAdvancing(harness, 1);

	const before = await harness.read();
	const sheet = await openSheet(page);

	expect(await queuedTrackIds(page)).toStrictEqual(['long', 'short']);

	await sheet.getByRole('button', { exact: true, name: 'Sort by tempo, slowest first' }).click();

	expect(await queuedTrackIds(page)).toStrictEqual(['short', 'long']);
	// The sort puts long next, which preloads on the next `timeupdate`
	await expect.poll(() => harness.read()).toMatchObject({ resolveCount: before.resolveCount + 1 });
	await expectAdvancing(harness, (before.element?.currentTime ?? 0) + 1);
	expect(await harness.read()).toMatchObject({
		currentIndex: 0,
		element: { currentSrc: before.element?.currentSrc, paused: false },
		status: 'playing',
	});
});

test('the stock tray header keeps its title, Shuffle and Clear on one line', async ({
	harness,
	isMobile,
	page,
}) => {
	test.skip(isMobile, 'A phone-width bar shows the overlay toggle in place of the queue button');

	const { bar } = regions(page);

	await harness.open();
	await page.getByRole('button', { name: 'Queue both' }).click();
	await openTray(page);

	const header = bar.locator('.pzm-queue-popover > .pzm-header');
	const centers = await Promise.all(
		[
			header.locator('.pzm-header-title'),
			header.getByRole('button', { exact: true, name: defaultLabels.shuffle }),
			header.getByRole('button', { exact: true, name: defaultLabels.clearQueue }),
		].map(async (part) => {
			const { height, y } = await box(part);

			return y + height / 2;
		}),
	);

	for (const center of centers) expect(Math.abs(center - (centers[0] ?? 0))).toBeLessThan(2);
});

async function switchThemeAndZoom(page: Page, surface: Locator): Promise<void> {
	const root = page.locator('pzm-root');
	const switcher = surface.getByRole('button', { exact: true, name: 'Switch waveform theme' });

	await switcher.click();
	await expect(root).toHaveAttribute('data-waveform-theme', 'ember');
	await switcher.click();
	await expect(root).toHaveAttribute('data-waveform-theme', 'frost');

	const before = (await readZoom(page)) ?? 0;

	await surface.getByRole('button', { exact: true, name: defaultLabels.zoomIn }).click();
	await expect.poll(() => readZoom(page)).toBeGreaterThan(before);
}

async function pickStockTheme(page: Page, surface: Locator): Promise<void> {
	const root = page.locator('pzm-root');
	const switcher = surface.getByRole('button', { exact: true, name: defaultLabels.waveformTheme });
	const row = page.getByRole('radiogroup', { name: defaultLabels.waveformTheme });

	await expect(root).toHaveAttribute('data-waveform-theme', 'ember');
	await switcher.click();
	await expect(row).toBeInViewport({ ratio: 1 });
	await expect(row.getByRole('radio', { name: 'Frost' })).toHaveCSS(
		'background-image',
		/^linear-gradient/,
	);

	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Enter');
	await expect(root).toHaveAttribute('data-waveform-theme', 'frost');
	await expect(row).toHaveCount(0);
	await expect(switcher).toBeFocused();

	await switcher.click();
	await expect(row).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(row).toHaveCount(0);
	await expect(switcher).toBeFocused();
}

test('the stock switcher in the bar opens its row whole on screen, and a keyboard pick swaps the theme', async ({
	harness,
	page,
}) => {
	await page.setViewportSize(columnsViewport);
	await harness.open({ query: { themes: 1 } });
	await page.getByRole('button', { name: 'Play long' }).click();
	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();
	await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));

	await pickStockTheme(page, regions(page).bar);
});

test('the stock switcher in the overlay closes its row on Escape and leaves the overlay open', async ({
	harness,
	page,
}) => {
	await harness.open({ query: { themes: 1 } });
	await page.getByRole('button', { name: 'Play long' }).click();
	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();
	await openOverlay(page);
	await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));

	await pickStockTheme(page, regions(page).overlay);
	await expect(regions(page).overlay).toBeVisible();
});

test("a site's switcher in the bar's panel controls switches the waveform theme beside working zoom buttons", async ({
	harness,
	page,
}) => {
	// A phone-width bar hides its panel
	await page.setViewportSize(columnsViewport);
	await harness.open({ query: { regions: 1 } });
	await page.getByRole('button', { name: 'Play long' }).click();
	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();
	await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));

	await switchThemeAndZoom(page, regions(page).bar);
});

test("a site's switcher in the overlay's panel controls switches the waveform theme beside working zoom buttons", async ({
	harness,
	page,
}) => {
	await harness.open({ query: { regions: 1 } });
	await page.getByRole('button', { name: 'Play long' }).click();
	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();
	await openOverlay(page);
	await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));

	await switchThemeAndZoom(page, regions(page).overlay);
});
