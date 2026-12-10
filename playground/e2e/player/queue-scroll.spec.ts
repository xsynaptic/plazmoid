import type { Locator, Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { expect, test } from './test.ts';

interface FrameSample {
	currentTop: number;
	scrollTop: number;
}

declare global {
	interface Window {
		queueFrames?: Array<FrameSample | undefined>;
	}
}

const columnsViewport = { height: 800, width: 1280 };
const phoneViewport = { height: 844, width: 390 };

const longQueueLength = 300;
const currentPosition = 200;

function regions(page: Page) {
	return {
		bar: page.getByRole('region', { name: defaultLabels.nowPlaying }),
		overlay: page.getByRole('dialog', { name: defaultLabels.nowPlaying }),
		sheet: page.getByRole('dialog', { name: defaultLabels.lists }),
	};
}

async function queueLongQueue(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Play long' }).click();
	await page.evaluate(
		({ length, position }) => {
			const state = window.playerPage?.store.getState();
			const [first] = state?.queue ?? [];
			if (!state || !first) throw new Error('The long fixture is not playing');

			state.queueTracks(
				Array.from({ length: length - 1 }, (_, index) => ({
					...first,
					title: `Copy ${String(index + 1)}`,
					trackId: `copy-${String(index + 1)}`,
				})),
			);
			state.moveTrack(0, position);
		},
		{ length: longQueueLength, position: currentPosition },
	);
	expect(await page.evaluate(() => window.playerPage?.store.getState().currentIndex)).toBe(
		currentPosition,
	);
}

// Row offsets for the same reason as the player: WebKit rects can disagree mid-slide
async function recordFrames(page: Page): Promise<void> {
	await page.evaluate(() => {
		const frames: Array<FrameSample | undefined> = [];

		const read = (): FrameSample | undefined => {
			const current = document.querySelector<HTMLElement>('.pzm-tray-track[data-current]');
			const list = current?.parentElement;
			if (!current || !list) return undefined;

			const first = list.firstElementChild;
			const scroller = current.closest('.pzm-overlay-list') ?? list;
			if (!(first instanceof HTMLElement) || scroller.getClientRects().length === 0)
				return undefined;

			return {
				currentTop: current.offsetTop - first.offsetTop - scroller.scrollTop,
				scrollTop: scroller.scrollTop,
			};
		};
		const sample = (): void => {
			frames.push(read());
			// An endless loop forces layout every frame and slows the other workers enough to time out
			if (frames.length < 240) requestAnimationFrame(sample);
		};

		Object.defineProperty(window, 'queueFrames', { configurable: true, value: frames });
		requestAnimationFrame(sample);
	});
}

// A frame's sample shows what the previous frame painted, so the first sample of the open list may predate its first paint
async function expectPaintedInPlace(page: Page): Promise<FrameSample> {
	await page.evaluate(
		() =>
			new Promise((resolve) => {
				let count = 10;

				const wait = (): void => {
					count -= 1;
					if (count === 0) resolve(undefined);
					else requestAnimationFrame(wait);
				};

				requestAnimationFrame(wait);
			}),
	);

	const frames = await page.evaluate(() => window.queueFrames ?? []);
	const shown = frames.filter((frame) => frame !== undefined);
	const last = shown.at(-1);
	if (!last) throw new Error('The queue was never shown');

	expect(shown.slice(1).length).toBeGreaterThan(5);
	for (const frame of shown.slice(1)) expect(frame).toStrictEqual(last);

	return last;
}

async function expectCurrentInView(list: Locator): Promise<void> {
	const current = list.locator('.pzm-tray-track[data-current]');

	await expect(current).toContainText('Long fixture');
	await expect(current).toBeInViewport({ ratio: 0.99 });

	const fit = await current.evaluate((row) => {
		const first = row.parentElement?.firstElementChild;
		const before = row.previousElementSibling;
		const scroller = row.closest('.pzm-overlay-list') ?? row.parentElement;
		if (
			!scroller ||
			!(row instanceof HTMLElement) ||
			!(first instanceof HTMLElement) ||
			!(before instanceof HTMLElement)
		) {
			throw new Error('The current row has no row before it');
		}

		const top = first.offsetTop + scroller.scrollTop;

		return {
			beforeTop: before.offsetTop - top,
			currentBottom: row.offsetTop + row.offsetHeight - top,
			height: scroller.clientHeight,
		};
	});

	expect(fit.beforeTop).toBe(0);
	expect(fit.currentBottom).toBeLessThanOrEqual(fit.height);
}

test.describe('the queue no longer opens at the top with the current track out of view', () => {
	test('a long queue in the bar tray opens on the current track, then leaves the reader alone', async ({
		harness,
		isMobile,
		page,
	}) => {
		test.skip(isMobile, 'A phone-width bar shows the overlay toggle in its place');

		const { bar } = regions(page);
		const list = bar.getByRole('list');

		await harness.open();
		await queueLongQueue(page);
		await recordFrames(page);
		await bar.getByRole('button', { exact: true, name: defaultLabels.queue }).click();
		await expect(list).toBeVisible();

		const painted = await expectPaintedInPlace(page);

		expect(painted.scrollTop).toBeGreaterThan(0);
		await expectCurrentInView(list);

		await list.evaluate((element) => {
			element.scrollTop = 0;
		});
		await page.evaluate(() => {
			const state = window.playerPage?.store.getState();
			if (state?.currentIndex === undefined) throw new Error('Nothing is current');

			state.moveTrack(state.currentIndex, 10);
		});
		await page.evaluate(() => new Promise(requestAnimationFrame));
		await page.evaluate(() => new Promise(requestAnimationFrame));
		expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
	});

	test('a long queue in the overlay opens on the current track when its Queue tab is chosen', async ({
		harness,
		isMobile,
		page,
	}) => {
		test.skip(isMobile, 'The columns layout needs a wide screen');

		const { overlay } = regions(page);

		await page.setViewportSize(columnsViewport);
		await harness.open({ query: { cued: 1 } });
		await queueLongQueue(page);
		await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
		await expect(overlay).toBeVisible();
		await expect.poll(() => overlay.evaluate((element) => element.getAnimations().length)).toBe(0);
		await recordFrames(page);
		await overlay.getByRole('tab', { name: defaultLabels.queue }).click();

		const painted = await expectPaintedInPlace(page);

		expect(painted.scrollTop).toBeGreaterThan(0);
		await expectCurrentInView(overlay.getByRole('tabpanel').getByRole('list'));
	});

	test('a long queue in the phone sheet opens on the current track each time the sheet opens', async ({
		harness,
		page,
	}) => {
		const { overlay, sheet } = regions(page);
		const opener = overlay.getByRole('button', { exact: true, name: defaultLabels.lists });
		const list = sheet.getByRole('tabpanel').getByRole('list');

		await page.setViewportSize(phoneViewport);
		await harness.open();
		await queueLongQueue(page);
		await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
		await expect(overlay).toBeVisible();
		await recordFrames(page);
		await opener.click();
		await expect(sheet).toBeVisible();

		const painted = await expectPaintedInPlace(page);

		expect(painted.scrollTop).toBeGreaterThan(0);
		await expectCurrentInView(list);

		await sheet.locator('.pzm-overlay-list').evaluate((element) => {
			element.scrollTop = 0;
		});
		await sheet.getByRole('button', { exact: true, name: defaultLabels.close }).click();
		await expect(sheet).toBeHidden();
		await recordFrames(page);
		await opener.click();
		await expect(sheet).toBeVisible();
		await expectPaintedInPlace(page);
		await expectCurrentInView(list);
	});

	test('a short queue that fits opens at the top and never moves', async ({
		harness,
		isMobile,
		page,
	}) => {
		test.skip(isMobile, 'A phone-width bar shows the overlay toggle in its place');

		const { bar } = regions(page);
		const list = bar.getByRole('list');

		await harness.open();
		await page.getByRole('button', { name: 'Play both from short' }).click();
		await recordFrames(page);
		await bar.getByRole('button', { exact: true, name: defaultLabels.queue }).click();
		await expect(list).toBeVisible();

		const painted = await expectPaintedInPlace(page);
		const frames = await page.evaluate(() => window.queueFrames ?? []);

		expect(painted.scrollTop).toBe(0);
		for (const frame of frames) if (frame) expect(frame.scrollTop).toBe(0);
		await expect(list.locator('.pzm-tray-track[data-current]')).toContainText('Short fixture');
		await expect(list.locator('.pzm-tray-track[data-current]')).toBeInViewport({ ratio: 0.99 });
	});
});
