import type { Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { seekSeconds } from './constants.ts';
import { expect, expectAdvancing, test } from './test.ts';

async function openQueue(page: Page, isMobile: boolean): Promise<void> {
	if (!isMobile) {
		await page
			.getByRole('region', { name: defaultLabels.nowPlaying })
			.getByRole('button', { exact: true, name: defaultLabels.queue })
			.click();
		return;
	}

	await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
	await page
		.getByRole('dialog', { name: defaultLabels.nowPlaying })
		.getByRole('button', { exact: true, name: defaultLabels.lists })
		.click();
}

test('a press on a page control plays', async ({ harness, page }) => {
	const streamResponses: Array<{ headers: Record<string, string>; status: number }> = [];

	page.on('response', (response) => {
		if (!response.url().includes('/audio/long.mp4')) return;

		streamResponses.push({ headers: response.headers(), status: response.status() });
	});

	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();

	await expectAdvancing(harness, 1);
	await expect(page.getByRole('button', { exact: true, name: defaultLabels.pause })).toBeVisible();
	expect(await harness.read()).toMatchObject({ status: 'playing' });
	expect(await harness.observed()).toMatchObject({ audioCount: 2 });
	expect(streamResponses).toContainEqual({
		headers: expect.objectContaining({
			'access-control-allow-origin': '*',
			'content-range': expect.stringMatching(/^bytes \d+-\d+\/\d+$/),
		}) as unknown,
		status: 206,
	});
});

test('pause and resume keep the loaded source', async ({ harness, page }) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	const { element } = await harness.read();
	const { loadstarts } = await harness.observed();

	await page.getByRole('button', { exact: true, name: defaultLabels.pause }).click();
	await expect.poll(() => harness.read()).toMatchObject({ element: { paused: true } });

	await page.getByRole('button', { exact: true, name: defaultLabels.play }).click();
	await expect.poll(() => harness.read()).toMatchObject({ element: { paused: false } });
	await expectAdvancing(harness, (element?.currentTime ?? 0) + 1);

	expect(await harness.read()).toMatchObject({ element: { currentSrc: element?.currentSrc } });
	expect(await harness.observed()).toMatchObject({ loadstarts });
	expect(await page.evaluate(() => window.playerPage?.presses)).toMatchObject([
		{ action: 'play-track', origin: 'page', trackId: 'long' },
		{ action: 'pause', trackId: 'long' },
		{ action: 'play', isResume: true, trackId: 'long' },
	]);
});

test('seek forward moves by the seek step and keeps playing', async ({ harness, page }) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	const before = await harness.read();
	const beforeSeconds = before.element?.currentTime ?? 0;

	await harness.press('seekForward');
	await expectAdvancing(harness, beforeSeconds + seekSeconds - 1);

	const landed = await harness.read();
	const landedSeconds = landed.element?.currentTime ?? 0;

	expect(landedSeconds).toBeLessThan(beforeSeconds + seekSeconds + 3);
	expect(landed.element?.duration).toBeCloseTo(60, 0);
	await expectAdvancing(harness, landedSeconds + 1);
});

test('next moves to the second row and plays it', async ({ harness, page }) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	// A press on an empty queue loads the whole payload, so the second row is already queued
	await expect(page.getByRole('button', { name: 'Queue short' })).toBeDisabled();
	await harness.press('next');

	await expect
		.poll(() => harness.read())
		.toMatchObject({ element: { currentSrc: expect.stringContaining('/short.mp4') } });
	await expectAdvancing(harness, 1);
});

test('the end of a track advances the queue without a press', async ({ harness, page }) => {
	await harness.open({ query: { rows: 'short,long' } });
	await page.getByRole('button', { name: 'Play short' }).click();

	await expect
		.poll(() => harness.read(), { timeout: 15_000 })
		.toMatchObject({ element: { currentSrc: expect.stringContaining('/long.mp4') } });
	await expectAdvancing(harness, 1);
	expect(await harness.read()).toMatchObject({ status: 'playing' });
});

test('the end of the play order is idle, and the next press reloads', async ({ harness, page }) => {
	await harness.open({ query: { rows: 'short' } });
	await page.getByRole('button', { name: 'Play short' }).click();

	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject({ status: 'idle' });

	await page.getByRole('button', { exact: true, name: defaultLabels.play }).click();

	await expect
		.poll(() => harness.read())
		.toMatchObject({ element: { currentSrc: expect.stringContaining('/short.mp4') } });
	await expectAdvancing(harness, 1);
});

test('clearing the queue while playing leaves it idle, not paused', async ({ harness, page }) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	await harness.press('clearQueue');
	await expect.poll(() => harness.read()).toMatchObject({ status: 'idle' });

	// Anything the element reports after the reset must not overwrite `idle`
	await page.waitForTimeout(1000);

	// `currentSrc` keeps the old URL after a reset in every engine; the attribute and the network state are what clear
	expect(await harness.read()).toMatchObject({
		element: { hasSource: false, networkState: 0 },
		isPaused: true,
		status: 'idle',
	});
});

test('switching rows mid-play ends playing, not stranded on a stale pause', async ({
	harness,
	page,
}) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	await page.getByRole('button', { name: 'Play short' }).click();

	await expect
		.poll(() => harness.read())
		.toMatchObject({ element: { currentSrc: expect.stringContaining('/short.mp4') } });
	await expectAdvancing(harness, 1);
	expect(await harness.read()).toMatchObject({ isPaused: false, status: 'playing' });
});

test('an outside pause after switching rows mid-play reads as paused', async ({
	harness,
	page,
}) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	await page.getByRole('button', { name: 'Play short' }).click();
	await expect
		.poll(() => harness.read())
		.toMatchObject({ element: { currentSrc: expect.stringContaining('/short.mp4') } });
	await expectAdvancing(harness, 1);

	await page.evaluate(() => window.playerPage?.store.getState().getMediaElement()?.pause());

	await expect.poll(() => harness.read()).toMatchObject({ isPaused: true, status: 'paused' });
	await expect(page.getByRole('button', { exact: true, name: defaultLabels.play })).toBeVisible();
});

test('picking the loaded row in the queue pauses and resumes it without reloading', async ({
	harness,
	isMobile,
	page,
}) => {
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	const { loadstarts } = await harness.observed();
	const pick = page.getByRole('button', { name: /^Long fixture/ });

	await openQueue(page, isMobile);
	await pick.click();
	await expect
		.poll(() => harness.read())
		.toMatchObject({ element: { paused: true }, isPaused: true, status: 'paused' });

	const { element } = await harness.read();

	await pick.click();
	await expectAdvancing(harness, (element?.currentTime ?? 0) + 1);

	expect(await harness.read()).toMatchObject({ resolveCount: 1, status: 'playing' });
	expect(await harness.observed()).toMatchObject({ loadstarts });
});
