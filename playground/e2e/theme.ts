import type { Page } from '@playwright/test';

export async function setRootTheme(page: Page, theme: string): Promise<void> {
	await page.evaluate((name) => {
		document.documentElement.dataset.testTheme = name;
	}, theme);
}
