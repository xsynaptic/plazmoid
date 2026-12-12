import { columnsViewport, regions } from './surfaces.ts';
import { expect, test } from './test.ts';

test.skip(({ isMobile }) => isMobile, 'The mini layout draws no track box');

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
