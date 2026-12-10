import type { Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { expect, test } from './test.ts';

test.skip(({ isMobile }) => !isMobile, 'The strip exists only in the mini layout');

function strip(page: Page) {
	return page
		.getByRole('region', { name: defaultLabels.nowPlaying })
		.getByRole('slider', { name: defaultLabels.seek });
}

test('a tap on the strip seeks to its share of the track', async ({ harness, page }) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expect(strip(page)).toBeVisible();

	const box = await strip(page).boundingBox();
	if (!box) throw new Error('The strip has no box to tap');

	await strip(page).tap({ position: { x: box.width / 4, y: box.height / 2 } });

	const position = async () => {
		const { currentTimeSeconds } = await harness.read();

		return currentTimeSeconds;
	};

	await expect.poll(position).toBeGreaterThan(14);
	expect(await position()).toBeLessThan(20);
});

test('a drag the browser cancels leaves the position where it was', async ({ harness, page }) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expect(strip(page)).toBeVisible();
	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();

	const slider = page.getByRole('region', { name: defaultLabels.nowPlaying }).locator('pzm-slider');
	const { currentTimeSeconds: before } = await harness.read();
	const box = await strip(page).boundingBox();
	if (!box) throw new Error('The strip has no box to press');

	const touch = {
		bubbles: true,
		buttons: 1,
		clientY: box.y + box.height / 2,
		isPrimary: true,
		pointerId: 1,
		pointerType: 'touch',
	};

	await strip(page).dispatchEvent('pointerdown', { ...touch, clientX: box.x + box.width / 4 });
	await strip(page).dispatchEvent('pointermove', { ...touch, clientX: box.x + box.width * 0.75 });
	await expect(slider).toHaveJSProperty('dragging', true);

	await strip(page).dispatchEvent('pointercancel', { ...touch, buttons: 0 });
	await expect(slider).toHaveJSProperty('dragging', false);

	const { currentTimeSeconds: after } = await harness.read();

	expect(after).toBeCloseTo(before, 0);
});
