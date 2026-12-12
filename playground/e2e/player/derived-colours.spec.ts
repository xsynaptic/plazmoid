import type { Locator } from '@playwright/test';

import { columnsViewport, openOverlay, openTray, regions } from './surfaces.ts';
import { expect, test } from './test.ts';

test.skip(({ isMobile }) => isMobile, 'The phone overlay holds the tray in its own sheet');

function colours(list: Locator, surface: string): Promise<{ expected: string; hover: string }> {
	return list.evaluate((element, mixed) => {
		const read = (background: string): string => {
			const probe = document.createElement('span');

			probe.style.backgroundColor = background;
			element.append(probe);

			const colour = getComputedStyle(probe).backgroundColor;

			probe.remove();

			return colour;
		};

		return {
			expected: read(`color-mix(in oklab, ${mixed} 90%, #fff)`),
			hover: read('var(--_pzm-hover)'),
		};
	}, surface);
}

test("a row's hover derives from the surface it sits on: the popover for the tray, the overlay's own surface in the overlay", async ({
	harness,
	page,
}) => {
	const { bar, overlay } = regions(page);

	await page.setViewportSize(columnsViewport);
	await harness.open();
	await page.locator('pzm-root').evaluate((root) => {
		root.style.setProperty('--pzm-surface', 'rgb(40 40 40)');
		root.style.setProperty('--pzm-popover', 'rgb(90 0 0)');
		root.style.setProperty('--pzm-overlay-surface', 'rgb(0 0 90)');
	});
	await page.getByRole('button', { name: 'Play long' }).click();

	await openTray(page);

	const tray = await colours(bar.locator('.pzm-tray-list'), 'rgb(90 0 0)');

	await page.keyboard.press('Escape');
	await openOverlay(page);

	const list = await colours(overlay.locator('.pzm-overlay-body'), 'rgb(0 0 90)');

	expect(tray.hover).toBe(tray.expected);
	expect(list.hover).toBe(list.expected);
});
