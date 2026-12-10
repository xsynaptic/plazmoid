import type { Locator } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { drag, mouseOnly } from './pointer.ts';
import { readState } from './state.ts';

test.beforeEach(async ({ page }) => {
	await page.goto('/fixtures/');
});

function readLens(led: Locator): Promise<string> {
	return led.evaluate((element) => {
		const style = getComputedStyle(element, '::after');

		return `${style.backgroundImage} ${style.backgroundColor}`;
	});
}

test(
	'each lens differs from the rest, and a button lights the LED it holds: idle while armed, lit once latched',
	{ tag: '@mobile' },
	async ({ page }) => {
		const lenses = await Promise.all(
			['#led', '#led-lit', '#led-warning', '#led-danger', '#led-idle', '#led-ok'].map((selector) =>
				readLens(page.locator(selector)),
			),
		);
		const [unlit, lit] = lenses;
		const idle = lenses[4];

		expect(new Set(lenses).size).toBe(lenses.length);

		const held = page.locator('#power .pzm-button .pzm-led');

		expect(await readLens(held)).toBe(unlit);

		await page.locator('#power .pzm-button').click();
		expect(await readLens(held)).toBe(lit);

		const armed = page.locator('#armed-led .pzm-button .pzm-led');

		expect(await readLens(armed)).toBe(idle);

		await page.locator('#armed-led .pzm-button').click();
		expect(await readLens(armed)).toBe(lit);
	},
);

test('a slider is at its origin, and its child LED lights only there', async ({
	isMobile,
	page,
}) => {
	test.skip(isMobile, mouseOnly);

	const host = page.locator('#rest');
	const led = host.locator(':scope > .pzm-led');
	const [unlit, lit] = [
		await readLens(page.locator('#led')),
		await readLens(page.locator('#led-lit')),
	];

	await host.locator('.pzm-slider').scrollIntoViewIfNeeded();
	expect(await readState(host, 'at-origin')).toBe(true);
	expect(await readLens(led)).toBe(lit);

	await drag(page, host.locator('.pzm-slider-cap'), { x: 20, y: 0 });
	expect(await readState(host, 'at-origin')).toBe(false);
	expect(await readLens(led)).toBe(unlit);

	await page.keyboard.press('Delete');
	expect(await readState(host, 'at-origin')).toBe(true);
	expect(await readLens(led)).toBe(lit);

	await host.evaluate((element) => {
		element.setAttribute('disabled', '');
	});
	expect(await readState(host, 'at-origin')).toBe(true);
	expect(await readLens(led)).toBe(unlit);

	await host.evaluate((element) => {
		element.removeAttribute('disabled');
		element.append(element.querySelector(':scope > .pzm-led') ?? '');
	});
	expect(await readLens(led)).toBe(lit);
});

test('a toggle lights the LED on its cap only while on', async ({ page }) => {
	const host = page.locator('#record');
	const led = host.locator('.pzm-toggle-cap > .pzm-led');
	const on = await readLens(led);

	await host.evaluate((element) => {
		element.setAttribute('value', 'safe');
	});
	await expect.poll(() => readLens(led)).not.toBe(on);
	expect(await readLens(led)).toBe(await readLens(page.locator('#led')));
});

test('an LED in a disabled latched button dims and does not go out', async ({ page }) => {
	const host = page.locator('#power');
	const held = host.locator('.pzm-button .pzm-led');
	const unlit = await readLens(held);

	await host.locator('.pzm-button').click();

	const lit = await readLens(held);

	await host.evaluate((element) => {
		element.setAttribute('disabled', '');
	});

	const dimmed = await readLens(held);

	expect(dimmed).not.toBe(lit);
	expect(dimmed).not.toBe(unlit);
});
