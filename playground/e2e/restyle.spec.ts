import type { Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { readTrace } from './trace.ts';

function writeText(page: Page): Promise<void> {
	return page.evaluate(async () => {
		const line = document.createElement('p');

		line.textContent = '0:00';
		document.querySelector('main')?.prepend(line);
		for (const text of ['0:01', '0:02', '0:03']) {
			await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
			document.body.getBoundingClientRect();
			performance.mark('write');
			line.textContent = text;
			document.body.getBoundingClientRect();
		}
	});
}

test(
	'a text write beside every control restyles a few elements, not the page',
	{ tag: '@trace' },
	async ({ browserName, page }) => {
		test.skip(browserName !== 'chromium', 'Reads the style recalc count over CDP');

		await page.goto('/fixtures/');
		await expect(page.getByRole('slider', { name: 'Level' })).toBeVisible();

		const session = await page.context().newCDPSession(page);
		const events = await readTrace(session, () => writeText(page));
		const recalcs = events.filter(
			({ args, name }) => name === 'UpdateLayoutTree' && args?.elementCount !== undefined,
		);
		const restyled = events
			.filter(({ name }) => name === 'write')
			.map(({ ts }) => recalcs.find((recalc) => recalc.ts > ts)?.args?.elementCount);

		expect(restyled).toHaveLength(3);
		// Over a thousand when a `:has()` sits outside its rule's subject
		for (const count of restyled) expect(count).toBeLessThan(100);
	},
);
