import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
	await page.goto('/fixtures/mirrored/');
});

async function centerPixel(page: Page, target: Locator): Promise<Array<number>> {
	const shot = await target.screenshot();

	return page.evaluate(
		async (source) => {
			const image = new Image();

			image.src = source;
			await image.decode();

			const canvas = document.createElement('canvas');

			canvas.width = image.width;
			canvas.height = image.height;

			const context = canvas.getContext('2d');
			if (!context) throw new Error('No 2d context');

			context.drawImage(image, 0, 0);

			return [
				...context
					.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1)
					.data.slice(0, 3),
			];
		},
		`data:image/png;base64,${shot.toString('base64')}`,
	);
}

function expectGreen([red = 0, green = 0, blue = 0]: Array<number>): void {
	expect(green).toBeGreaterThan(180);
	expect(Math.max(red, blue)).toBeLessThan(100);
}

test(
	'an icon whose ids repeat later on the page paints in the button and after it, as does one styled through its prefixed id',
	{ tag: '@mobile' },
	async ({ page }) => {
		for (const name of ['gradient', 'use', 'encoded']) {
			await test.step(name, async () => {
				expectGreen(await centerPixel(page, page.locator(`#${name} .pzm-button-cap svg`)));
				expectGreen(await centerPixel(page, page.locator(`#${name}-twin`)));
			});
		}
		expectGreen(await centerPixel(page, page.locator('#styled .pzm-button-cap svg')));
	},
);

test(
	'a mirrored original takes no room, no pointer, and no place in the accessibility tree',
	{ tag: '@mobile' },
	async ({ browserName, page }) => {
		const button = page.locator('#gradient');
		const original = button.locator(':scope > svg');

		await expect(original).toBeHidden();
		expect(await original.evaluate((icon) => getComputedStyle(icon).visibility)).toBe('hidden');
		expect(
			await button.evaluate((host) => {
				const box = host.querySelector('.pzm-button')?.getBoundingClientRect();
				if (!box) throw new Error('No button');

				const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);

				return hit?.closest('.pzm-button') !== null;
			}),
		).toBe(true);
		expect(
			await page.evaluate(() => {
				const root = document.documentElement;

				return root.scrollWidth <= root.clientWidth && root.scrollHeight <= root.clientHeight;
			}),
		).toBe(true);

		// Playwright's own tree counts a text node by its parent's style, so this reads the browser's tree over CDP
		if (browserName !== 'chromium') return;

		const session = await page.context().newCDPSession(page);
		const { nodes } = await session.send('Accessibility.getFullAXTree');

		await session.detach();

		expect(
			nodes.filter(
				(node) => !node.ignored && node.role?.value === 'StaticText' && node.name?.value === 'Go',
			),
		).toHaveLength(1);
	},
);

test(
	'buttons cloned or written back from their own markup hold one native button and still paint',
	{ tag: '@mobile' },
	async ({ page }) => {
		await page.evaluate(() => {
			const main = document.querySelector('main');
			const worded = document.querySelector('#worded');
			if (!main || !worded) throw new Error('The fixture is missing');

			main.innerHTML = main.getHTML();
			main.append(worded.cloneNode(true));
		});

		await expect(page.locator('pzm-button')).toHaveCount(6);
		await expect(page.locator('pzm-button button')).toHaveCount(6);
		await expect(page.locator('#worded .pzm-button-cap').last()).toHaveText('Go');
		expectGreen(await centerPixel(page, page.locator('#gradient .pzm-button-cap svg')));
	},
);
