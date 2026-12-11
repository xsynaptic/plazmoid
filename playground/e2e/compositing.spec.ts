import { expect, test } from '@playwright/test';

import type { TraceEvent } from './trace.ts';

import { readTrace } from './trace.ts';

const capStyles = { round: '--pzm-button-radius-ratio: 0.5', square: '' };

const travelling = [
	'pzm-button-spinner-cross',
	'pzm-button-spinner-rise',
	'pzm-button-spinner-spin',
];

const cases = [
	{ copies: 1, motion: 'no-preference', names: travelling },
	{ copies: 20, motion: 'no-preference', names: travelling },
	{ copies: 1, motion: 'reduce', names: ['pzm-button-busy'] },
] as const;

function failures(events: Array<TraceEvent>): Array<string> {
	const names = new Map(
		events
			.filter(({ name, ph }) => name === 'Animation' && ph === 'b')
			.map(({ args, id2 }) => [id2?.local, args?.data?.displayName]),
	);

	return events
		.filter(({ args, name }) => name === 'Animation' && args?.data?.compositeFailed)
		.map(
			({ args, id2 }) =>
				`${String(names.get(id2?.local))}: ${String(args?.data?.compositeFailed)} ${String(args?.data?.unsupportedProperties)}`,
		);
}

for (const { copies, motion, names } of cases) {
	test(
		`${String(copies)} busy spinner(s) of each shape under ${motion} motion run on the compositor and leave the main thread idle once started`,
		{ tag: '@trace' },
		async ({ browserName, page }) => {
			test.skip(browserName !== 'chromium', 'Reads compositing from a trace over CDP');

			await page.emulateMedia({ reducedMotion: motion });
			await page.goto('/fixtures/solo/button/');
			await expect(page.locator('#solo .pzm-button')).toBeVisible();

			const session = await page.context().newCDPSession(page);
			const events = await readTrace(session, async () => {
				const styles = Object.values(capStyles).flatMap((style) =>
					Array.from({ length: copies }, () => style),
				);

				await page.locator('#solo').evaluate((solo, buttonStyles) => {
					for (const style of buttonStyles) {
						solo.insertAdjacentHTML(
							'beforeend',
							`<pzm-button aria-label="Load" busy style="--pzm-button-spinner: rgb(255 120 0); ${style}"><span>Q</span></pzm-button>`,
						);
					}
				}, styles);
				await expect(page.locator('#solo .pzm-button-spinner')).toHaveCount(styles.length);
				await page.evaluate(async () => {
					await new Promise((resolve) => setTimeout(resolve, 500));
					performance.mark('started');
					await new Promise((resolve) => setTimeout(resolve, 1000));
				});
			});

			const started = events.find(({ name }) => name === 'started')?.ts ?? 0;
			const work = events.filter(
				({ name, ts }) => ts > started && ['Layout', 'Paint', 'UpdateLayoutTree'].includes(name),
			);
			const running = new Set(
				events
					.filter(({ name }) => name === 'Animation')
					.map(({ args }) => args?.data?.displayName),
			);

			for (const name of names) expect(running).toContain(name);
			expect.soft(failures(events)).toEqual([]);
			// An animation on the main thread restyles about sixty times in this second
			expect(work.length).toBeLessThan(5);
		},
	);
}
