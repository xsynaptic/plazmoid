import type { Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { expect } from './test.ts';

export const columnsViewport = { height: 800, width: 1280 };
export const phoneViewport = { height: 844, width: 390 };

export async function openOverlay(page: Page): Promise<void> {
	const { overlay } = regions(page);

	await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
	await expect(overlay).toBeVisible();
	await expect.poll(() => overlay.evaluate((element) => element.getAnimations().length)).toBe(0);
}

export async function openTray(page: Page): Promise<void> {
	const { bar } = regions(page);

	await bar.getByRole('button', { exact: true, name: defaultLabels.queue }).click();
	await expect(bar.getByRole('list')).toBeVisible();
}

export function regions(page: Page) {
	return {
		bar: page.getByRole('region', { name: defaultLabels.nowPlaying }),
		hostMenu: page.getByRole('menu'),
		overlay: page.getByRole('dialog', { name: defaultLabels.nowPlaying }),
		sheet: page.getByRole('dialog', { name: defaultLabels.lists }),
	};
}
