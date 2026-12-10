import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { boxOf } from './pointer.ts';

test.beforeEach(async ({ page }) => {
	await page.goto('/fixtures/');
});

async function setLabel(host: Locator, text: string, tokens: Record<string, string> = {}) {
	await host.evaluate(
		(element, { entries, text }) => {
			const legend = document.createElement('span');

			legend.textContent = text;
			element.replaceChildren(legend);
			for (const [name, value] of entries) element.style.setProperty(name, value);
		},
		{ entries: Object.entries(tokens), text },
	);
	await expect(host.locator('.pzm-button-cap > span')).toHaveText(text);
}

const geometry = {
	'--pzm-button-aspect-ratio': '1.5',
	'--pzm-button-gap-ratio': '0.1',
	'--pzm-button-padding-ratio': '0.4',
	'--pzm-button-size': '40px',
};

test(
	'a long label widens the button by its padding and gap, and a short one keeps the least width',
	{ tag: '@mobile' },
	async ({ page }) => {
		const host = page.locator('#next');
		const button = host.locator('.pzm-button');
		const legend = host.locator('.pzm-button-cap > span');

		await host.evaluate((element, entries) => {
			for (const [name, value] of entries) element.style.setProperty(name, value);
		}, Object.entries(geometry));
		expect(await boxOf(button)).toMatchObject({ height: 40, width: 60 });

		await setLabel(host, 'Shuffle the queue', geometry);
		await expect(legend).toHaveCSS('padding-left', '16px');

		const wide = await boxOf(button);
		const text = await boxOf(legend);

		expect(wide.height).toBe(40);
		expect(wide.width).toBeGreaterThan(60);
		expect(wide.width).toBeCloseTo(text.width + 8, 0);

		await setLabel(host, 'M', geometry);
		expect(await boxOf(button)).toMatchObject({ height: 40, width: 60 });
	},
);

async function setIcon(host: Locator, viewBox: string, tokens: Record<string, string>) {
	await host.evaluate(
		(element, { entries, viewBox }) => {
			const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

			icon.setAttribute('viewBox', viewBox);
			element.replaceChildren(icon);
			for (const [name, value] of entries) element.style.setProperty(name, value);
		},
		{ entries: Object.entries(tokens), viewBox },
	);
	await expect(host.locator('.pzm-button-cap > svg')).toHaveAttribute('viewBox', viewBox);
}

test(
	'an icon keeps its proportions, and the button widens to fit it or narrows to it with no least width',
	{ tag: '@mobile' },
	async ({ page }) => {
		const host = page.locator('#next');
		const button = host.locator('.pzm-button');
		const icon = host.locator('.pzm-button-cap > svg');
		const size = { '--pzm-button-icon-ratio': '0.6', '--pzm-button-size': '40px' };

		await setIcon(host, '0 0 30 10', size);
		expect(await boxOf(icon)).toMatchObject({ height: 24, width: 72 });
		expect(await boxOf(button)).toMatchObject({ height: 40, width: 72 });

		await setIcon(host, '0 0 5 10', size);
		expect(await boxOf(icon)).toMatchObject({ height: 24, width: 12 });
		expect(await boxOf(button)).toMatchObject({ height: 40, width: 40 });

		await setIcon(host, '0 0 5 10', { ...size, '--pzm-button-aspect-ratio': '0' });
		expect(await boxOf(button)).toMatchObject({ height: 40, width: 12 });
	},
);

test(
	'a stacked legend centers its ink on the icon at its own font ratio and leaves the button as wide as the icon makes it',
	{ tag: '@mobile' },
	async ({ page }) => {
		const host = page.locator('#next');
		const stacked = host.locator('.pzm-button-cap > [data-pzm-button-stacked]');

		await setIcon(host, '0 0 10 10', {
			'--pzm-button-size': '40px',
			'--pzm-button-stacked-font-ratio': '0.3',
		});
		await host.evaluate((element) => {
			const count = document.createElement('span');

			count.dataset.pzmButtonStacked = '';
			count.textContent = '30';
			element.append(count);
		});
		await expect(stacked).toHaveText('30');
		await expect(stacked).toHaveCSS('padding-left', '0px');

		const icon = await boxOf(host.locator('.pzm-button-cap > svg'));
		const number = await boxOf(stacked);
		const isTrimmed = await stacked.evaluate(() =>
			CSS.supports('text-box', 'trim-both cap alphabetic'),
		);

		await expect(stacked).toHaveCSS('font-size', '12px');
		expect(number.height < 12).toBe(isTrimmed);
		expect(number.x + number.width / 2).toBeCloseTo(icon.x + icon.width / 2, 0);
		expect(number.y + number.height / 2).toBeCloseTo(icon.y + icon.height / 2, 0);
		expect(await boxOf(host.locator('.pzm-button'))).toMatchObject({ height: 40, width: 40 });
	},
);

async function addToColumn(page: Page): Promise<Locator> {
	await page.evaluate(() => {
		const column = document.createElement('div');
		const host = document.createElement('pzm-button');
		const legend = document.createElement('span');

		column.id = 'column';
		column.style.cssText = 'display: flex; flex-direction: column; inline-size: 400px';
		legend.textContent = 'Clear';
		host.append(legend);
		column.append(host);
		document.body.append(column);
	});

	return page.locator('#column .pzm-button');
}

test('a label button in a column keeps its own width', { tag: '@mobile' }, async ({ page }) => {
	const button = await addToColumn(page);
	const box = await boxOf(button);

	expect(box.width).toBeLessThan(200);
});

test('a label fits inside a small cap', { tag: '@mobile' }, async ({ page }) => {
	const host = page.locator('#next');

	await setLabel(host, 'Shuffle', {
		'--pzm-button-font-ratio': '0.6',
		'--pzm-button-size': '20px',
	});

	const cap = await boxOf(host.locator('.pzm-button-cap'));
	const legend = await boxOf(host.locator('.pzm-button-cap > span'));

	expect(legend.height).toBe(12);
	expect(legend.y).toBeGreaterThanOrEqual(cap.y);
	expect(legend.y + legend.height).toBeLessThanOrEqual(cap.y + cap.height);
	expect(legend.x).toBeGreaterThanOrEqual(cap.x);
	expect(legend.x + legend.width).toBeLessThanOrEqual(cap.x + cap.width);
});

test('a latched label takes the lit legend glow', { tag: '@mobile' }, async ({ page }) => {
	const host = page.locator('#mute');
	const legend = host.locator('.pzm-button-cap > span');

	await setLabel(host, 'Mute');

	const readFilter = (): Promise<string> =>
		legend.evaluate((element) => getComputedStyle(element).filter);
	const rest = await readFilter();

	await host.locator('.pzm-button').click();
	await expect(host.locator('.pzm-button')).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(readFilter).not.toBe(rest);
});

test(
	'a label button inside a ring stays as wide as it is tall',
	{ tag: '@mobile' },
	async ({ page }) => {
		const host = page.locator('#ring-button pzm-button');

		await setLabel(host, 'Shuffle the queue');

		const box = await boxOf(host.locator('.pzm-button'));

		expect(box.width).toBeCloseTo(box.height, 1);
	},
);
