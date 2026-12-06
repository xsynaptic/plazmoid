import type { Page } from '@playwright/test';

import { expect, test } from '#e2e/test.ts';
import { defaultLabels } from '#labels.ts';

const columnsViewport = { height: 800, width: 1280 };
const phoneViewport = { height: 844, width: 390 };

function tabKey(browserName: string): string {
	return browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
}

function menuName(title: string): string {
	return defaultLabels.trackMenu.replace('{title}', () => title);
}

function menuRequests(page: Page) {
	return page.evaluate(() => window.playerPage?.menuRequests ?? []);
}

function regions(page: Page) {
	return {
		bar: page.getByRole('region', { name: defaultLabels.nowPlaying }),
		hostMenu: page.getByRole('menu'),
		overlay: page.getByRole('dialog', { name: defaultLabels.nowPlaying }),
		sheet: page.getByRole('dialog', { name: defaultLabels.lists }),
	};
}

async function openOverlay(page: Page): Promise<void> {
	const { overlay } = regions(page);

	await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
	await expect(overlay).toBeVisible();
	await expect.poll(() => overlay.evaluate((element) => element.getAnimations().length)).toBe(0);
}

async function openTray(page: Page): Promise<void> {
	const { bar } = regions(page);

	await bar.getByRole('button', { exact: true, name: defaultLabels.queue }).click();
	await expect(bar.getByRole('list')).toBeVisible();
}

test.describe('in the bar', () => {
	test.skip(
		({ isMobile }) => isMobile,
		'A phone-width bar shows the overlay toggle in their place',
	);

	test("a queue row's button hands the host its track, whose menu takes a click inside the open tray", async ({
		harness,
		page,
	}) => {
		const { bar, hostMenu } = regions(page);

		await harness.open({ query: { menu: 1 } });
		await page.getByRole('button', { name: 'Queue both' }).click();
		await openTray(page);
		await bar.getByRole('button', { name: menuName('Short fixture') }).click();

		await expect(hostMenu).toBeVisible();
		expect(await menuRequests(page)).toStrictEqual([{ origin: 'tray', trackId: 'short' }]);

		await hostMenu.getByRole('menuitem', { name: 'Share short' }).click();

		await expect(hostMenu).toHaveCount(0);
		await expect(bar.getByRole('list')).toBeVisible();
		expect(await page.evaluate(() => window.playerPage?.menuChoices)).toStrictEqual(['short']);
	});

	test('the bar button hands the host the displayed track and gives way below phone width', async ({
		harness,
		page,
	}) => {
		const { bar } = regions(page);
		const barMenu = bar.getByRole('button', { name: menuName('Long fixture') });

		await harness.open({ query: { menu: 1 } });
		await page.getByRole('button', { name: 'Queue both' }).click();
		await barMenu.click();
		expect(await menuRequests(page)).toStrictEqual([{ origin: 'bar', trackId: 'long' }]);
		await page.keyboard.press('Escape');

		await page.setViewportSize({ height: 800, width: 400 });
		await expect(barMenu).toBeHidden();
	});

	test('reaches a row button by Tab, opens it by Enter, and closes only the host menu on Escape', async ({
		browserName,
		harness,
		page,
	}) => {
		const { bar, hostMenu } = regions(page);

		await harness.open({ query: { menu: 1 } });
		await page.getByRole('button', { name: 'Queue both' }).click();
		await openTray(page);
		await bar.getByRole('button', { name: /^Long fixture/ }).focus();
		await page.keyboard.press(tabKey(browserName));

		const rowMenu = bar
			.getByRole('listitem')
			.getByRole('button', { name: menuName('Long fixture') });

		await expect(rowMenu).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(hostMenu).toBeVisible();
		await expect(rowMenu).toHaveAttribute('aria-expanded', 'true');
		await expect(rowMenu).toHaveAttribute('aria-haspopup', 'menu');

		await page.keyboard.press('Escape');
		await expect(hostMenu).toHaveCount(0);
		await expect(rowMenu).toHaveAttribute('aria-expanded', 'false');
		await expect(rowMenu).toBeFocused();
		await expect(bar.getByRole('list')).toBeVisible();
	});

	test('a second press on the bar button or a row button closes the menu it opened', async ({
		harness,
		page,
	}) => {
		const { bar, hostMenu } = regions(page);

		await harness.open({ query: { menu: 1 } });
		await page.getByRole('button', { name: 'Queue both' }).click();
		await openTray(page);

		const rowMenu = bar
			.getByRole('listitem')
			.getByRole('button', { name: menuName('Long fixture') });
		const barMenu = bar
			.locator('pzm-track-menu-button')
			.getByRole('button', { name: menuName('Long fixture') });

		for (const button of [rowMenu, barMenu]) {
			await button.click();
			await expect(hostMenu).toBeVisible();
			await expect(button).toHaveAttribute('aria-expanded', 'true');
			await button.click();
			await expect(hostMenu).toHaveCount(0);
			await expect(button).toHaveAttribute('aria-expanded', 'false');
		}

		expect(await menuRequests(page)).toHaveLength(2);
	});
});

test.describe('in the overlay', () => {
	test("the host menu's item takes a click in the columns layout", async ({
		harness,
		isMobile,
		page,
	}) => {
		test.skip(isMobile, 'The columns layout needs a wide screen');

		const { hostMenu, overlay } = regions(page);

		await page.setViewportSize(columnsViewport);
		await harness.open({ query: { menu: 1 } });
		await page.getByRole('button', { name: 'Queue both' }).click();
		await openOverlay(page);

		await overlay
			.locator('.pzm-overlay-head')
			.getByRole('button', { name: menuName('Long fixture') })
			.click();
		await hostMenu.getByRole('menuitem', { name: 'Share long' }).click();
		await overlay
			.getByRole('listitem')
			.getByRole('button', { name: menuName('Short fixture') })
			.click();
		await hostMenu.getByRole('menuitem', { name: 'Share short' }).click();

		expect(await page.evaluate(() => window.playerPage?.menuChoices)).toStrictEqual([
			'long',
			'short',
		]);
		expect(await menuRequests(page)).toStrictEqual([
			{ origin: 'overlay', trackId: 'long' },
			{ origin: 'tray', trackId: 'short' },
		]);
		await expect(overlay).toBeVisible();
	});

	test("the host menu's item takes a click in the phone sheet, and Escape leaves the sheet open", async ({
		harness,
		page,
	}) => {
		const { hostMenu, overlay, sheet } = regions(page);

		await page.setViewportSize(phoneViewport);
		await harness.open({ query: { menu: 1 } });
		await page.getByRole('button', { name: 'Queue both' }).click();
		await openOverlay(page);
		await overlay.getByRole('button', { exact: true, name: defaultLabels.lists }).click();
		await expect(sheet).toBeVisible();

		const rowMenu = sheet.getByRole('button', { name: menuName('Short fixture') });

		await rowMenu.click();
		await expect(rowMenu).toHaveAttribute('aria-expanded', 'true');
		await page.keyboard.press('Escape');
		await expect(hostMenu).toHaveCount(0);
		await expect(sheet).toBeVisible();

		await rowMenu.click();
		await hostMenu.getByRole('menuitem', { name: 'Share short' }).click();

		expect(await page.evaluate(() => window.playerPage?.menuChoices)).toStrictEqual(['short']);
		await expect(sheet).toBeVisible();
	});

	test('reaches the head button from Close by Tab, and Escape closes only the host menu', async ({
		browserName,
		harness,
		isMobile,
		page,
	}) => {
		test.skip(isMobile, 'A touch screen has no Tab');

		const { hostMenu, overlay } = regions(page);
		const head = overlay.locator('.pzm-overlay-head');
		const headMenu = head.getByRole('button', { name: menuName('Long fixture') });

		await page.setViewportSize(columnsViewport);
		await harness.open({ query: { menu: 1 } });
		await page.getByRole('button', { name: 'Queue both' }).click();
		await openOverlay(page);
		await head.getByRole('button', { exact: true, name: defaultLabels.close }).focus();
		await page.keyboard.press(tabKey(browserName));
		await expect(headMenu).toBeFocused();

		await page.keyboard.press('Enter');
		await expect(hostMenu).toBeVisible();
		await expect(headMenu).toHaveAttribute('aria-expanded', 'true');
		await page.keyboard.press('Escape');
		await expect(hostMenu).toHaveCount(0);
		await expect(overlay).toBeVisible();

		await headMenu.click();
		await expect(hostMenu).toBeVisible();
		await headMenu.click();
		await expect(hostMenu).toHaveCount(0);
		expect(await menuRequests(page)).toHaveLength(2);
	});
});
