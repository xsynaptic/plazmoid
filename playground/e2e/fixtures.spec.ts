import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';

import { collectConsole } from './console-messages.ts';
import { strippedProject, test } from './stripped.ts';

test(
	'the fixtures have no axe violations, keep every scale mark inside its control, and load with a clean console',
	{ tag: ['@mobile', '@stripped'] },
	async ({ browserName, page }, testInfo) => {
		const messages = collectConsole(page);

		await page.goto('/fixtures/');
		await expect(page.getByRole('slider', { name: 'Level' })).toBeVisible();

		// Axe reads the same DOM in every engine, stripped or not
		if (browserName === 'chromium' && testInfo.project.name !== strippedProject) {
			const results = await new AxeBuilder({ page })
				.withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
				.analyze();

			await testInfo.attach('incomplete', {
				body: JSON.stringify(results.incomplete, undefined, '\t'),
				contentType: 'application/json',
			});
			expect.soft(results.violations).toEqual([]);
		}

		const outside = await page.evaluate(() =>
			[...document.querySelectorAll('.pzm-dial-scale > *, .pzm-slider-scale > *')].flatMap(
				(mark) => {
					const control = mark.parentElement?.parentElement;
					if (!control) return ['orphan'];

					const box = control.getBoundingClientRect();
					const own = mark.getBoundingClientRect();
					const overhang = Math.max(
						box.left - own.left,
						box.top - own.top,
						own.right - box.right,
						own.bottom - box.bottom,
					);

					// Subpixel glyph bounds round either way
					return overhang > 0.5
						? [`${mark.textContent || 'tick'} by ${overhang.toFixed(1)}px`]
						: [];
				},
			),
		);

		expect.soft(outside).toEqual([]);
		expect(messages).toEqual([]);
	},
);

test('a dial and a slider make room for a scale whether its points come before the control or after', async ({
	page,
}) => {
	await page.goto('/fixtures/');

	for (const [id, part] of [
		['scaled-dial', 'dial'],
		['scaled', 'slider'],
	] as const) {
		const host = page.locator(`#${id}`);
		const readBand = (): Promise<string> =>
			host
				.locator(`.pzm-${part}`)
				.evaluate(
					(control, name) => getComputedStyle(control).getPropertyValue(name),
					`--_pzm-${part}-scale-band`,
				);
		const before = await readBand();

		expect(before).not.toBe('0px');
		await host.evaluate((element) => {
			element.append(...element.querySelectorAll(':scope > [data-pzm-value]'));
		});
		expect(await readBand()).toBe(before);
	}
});

// axe exempts custom-element hosts from `aria-prohibited-attr` and never checks that a name reaches the inner control
test('each control takes its name from the host', async ({ page }) => {
	await page.goto('/fixtures/');

	await expect(page.getByRole('slider', { name: 'Level' })).toBeVisible();
	await expect(page.getByRole('slider', { name: 'Send' })).toBeVisible();
	await expect(page.getByRole('spinbutton', { name: 'Tempo' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Mute' })).toBeVisible();
	await expect(page.getByRole('radiogroup', { name: 'Mode' })).toBeVisible();
	await expect(page.getByRole('radio', { checked: true, name: 'LP' })).toBeVisible();
});
