import type { Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';
import { readFileSync } from 'node:fs';

import { columnsViewport, openOverlay } from './surfaces.ts';
import { expect, test } from './test.ts';

interface Observed {
	dialogOpen: boolean;
	viewOpen: boolean;
}

interface PathStep {
	seen: Observed;
	step: string;
}

const witnessPath = new URL('../../../verify/models/overlay/witness.tla', import.meta.url);

const pathStepPattern =
	/\[step \|-> "(\w+)", seen \|-> \[dialogOpen \|-> (TRUE|FALSE), viewOpen \|-> (TRUE|FALSE)\]\]/g;

function readPath(): Array<PathStep> {
	return Array.from(
		readFileSync(witnessPath, 'utf8').matchAll(pathStepPattern),
		([, step = '', dialogOpen, viewOpen]) => ({
			seen: { dialogOpen: dialogOpen === 'TRUE', viewOpen: viewOpen === 'TRUE' },
			step,
		}),
	);
}

function observe(page: Page): Promise<Observed> {
	return page.evaluate(() => {
		const dialog = document.querySelector('dialog.pzm-overlay');

		return {
			dialogOpen: dialog instanceof HTMLDialogElement && dialog.open,
			viewOpen: window.playerPage?.view.getState().isOverlayOpen ?? false,
		};
	});
}

test('the witness path of the overlay model replays in the browser', async ({ harness, page }) => {
	const overlay = page.getByRole('dialog', { name: defaultLabels.nowPlaying });
	const path = readPath();
	const steps: Array<[name: string, perform: () => Promise<void>]> = [
		['YouQueueATrack', () => page.getByRole('button', { name: 'Play long' }).click()],
		[
			'YouExpand',
			() => page.getByRole('button', { exact: true, name: defaultLabels.expand }).click(),
		],
		['YouPressEscape', () => page.keyboard.press('Escape')],
		[
			'TheHostOpensIt',
			() =>
				page.evaluate(() => {
					window.playerPage?.view.getState().setOverlayOpen(true);
				}),
		],
		[
			'YouClose',
			() => overlay.getByRole('button', { exact: true, name: defaultLabels.close }).click(),
		],
		[
			'TheExitFinishes',
			() =>
				page.evaluate(() => {
					window.playerPage?.finishExits();
				}),
		],
	];

	expect(steps.map(([name]) => name)).toStrictEqual(path.map(({ step }) => step));

	await harness.open({ query: { heldExits: 1 } });

	for (const [index, [, perform]] of steps.entries()) {
		await perform();
		await expect.poll(() => observe(page)).toStrictEqual(path[index]?.seen);
	}
});

test.describe('the phone sheet', () => {
	test.skip(({ isMobile }) => !isMobile, 'The sheet exists only in the phone layout');

	test('a sheet dismissed by a drag reopens on screen', async ({ harness, page }) => {
		const opener = page
			.getByRole('dialog', { name: defaultLabels.nowPlaying })
			.getByRole('button', { exact: true, name: defaultLabels.lists });
		const sheet = page.getByRole('dialog', { name: defaultLabels.lists });

		const settled = () =>
			expect.poll(() => sheet.evaluate((element) => element.getAnimations().length)).toBe(0);

		await harness.open();
		await page.getByRole('button', { name: 'Play long' }).click();
		await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
		await opener.click();
		await expect(sheet).toBeVisible();
		await settled();

		// A press on a button never grabs, so the drag starts on the header row between the tabs and Close
		const from = await sheet.getByRole('tablist').evaluate((tablist) => {
			const row = tablist.parentElement;
			if (!row) throw new Error('The tablist sits in no header row');

			const { bottom, left, right, top } = row.getBoundingClientRect();
			const y = (top + bottom) / 2;

			for (let x = right - 1; x > left; x -= 4) {
				if (document.elementFromPoint(x, y) === row) return { x, y };
			}

			throw new Error('The header row has no bare stretch to grab');
		});

		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		for (const step of [1, 2, 3, 4]) await page.mouse.move(from.x, from.y + step * 100);
		await page.mouse.up();
		await expect(sheet).toBeHidden();

		await opener.click();
		await expect(sheet).toBeVisible();
		await settled();
		await expect(sheet).toBeInViewport({ ratio: 0.9 });
		expect(await sheet.evaluate((element) => element.style.translate)).toBe('');
	});

	test('a touch held on the waveform swaps the title block to the cue point under it, and back past the cancel zone', async ({
		harness,
		page,
	}) => {
		const overlay = page.getByRole('dialog', { name: defaultLabels.nowPlaying });
		const slider = overlay.getByRole('slider', { name: defaultLabels.seek });
		const readout = overlay.locator('.pzm-scrub-readout');
		const bubble = overlay.locator('.pzm-progress-strip .pzm-wavestrip-readout');

		await harness.open({ query: { cued: 1 } });
		await page.getByRole('button', { name: 'Play long' }).click();
		await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
		await expect(slider).not.toHaveAttribute('aria-valuemax', '0');

		await expect.poll(() => overlay.evaluate((element) => element.getAnimations().length)).toBe(0);

		const box = await slider.boundingBox();
		if (!box) throw new Error('The waveform has no box to press');

		// Low on the strip, clear of the cue row a press would snap to
		const touch = {
			bubbles: true,
			buttons: 1,
			clientX: box.x + box.width * 0.75,
			clientY: box.y + box.height * 0.75,
			isPrimary: true,
			pointerId: 1,
			pointerType: 'touch',
		};

		await slider.dispatchEvent('pointerdown', touch);
		await expect(readout).toBeVisible();

		const seconds = Number(await slider.getAttribute('aria-valuenow'));

		await expect(readout).toHaveText(`Cue TitleCue Artist0:${String(seconds)}`);
		expect(await bubble.evaluate((element) => element.matches(':popover-open'))).toBe(true);
		await expect(bubble).toBeHidden();

		await slider.dispatchEvent('pointermove', {
			...touch,
			clientX: box.x + box.width / 2,
			clientY: box.y - 100,
		});
		await expect(readout).toBeHidden();

		await slider.dispatchEvent('pointermove', { ...touch, clientX: box.x + box.width / 2 });
		await expect(readout).toBeVisible();

		await slider.dispatchEvent('pointerup', { ...touch, buttons: 0 });
		await expect(readout).toBeHidden();
		await expect(overlay.getByText('Long fixture')).toBeVisible();
	});

	test('a touch that lifts while the track plays leaves the hidden readout hidden', async ({
		harness,
		page,
	}) => {
		const overlay = page.getByRole('dialog', { name: defaultLabels.nowPlaying });
		const slider = overlay.getByRole('slider', { name: defaultLabels.seek });
		const bubble = overlay.locator('.pzm-progress-strip .pzm-wavestrip-readout');

		await harness.open({ query: { cued: 1 } });
		await page.getByRole('button', { name: 'Play long' }).click();
		await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
		await expect(slider).not.toHaveAttribute('aria-valuemax', '0');

		const box = await slider.boundingBox();
		if (!box) throw new Error('The waveform has no box to press');

		const touch = {
			bubbles: true,
			buttons: 1,
			clientX: box.x + box.width * 0.5,
			clientY: box.y + box.height * 0.75,
			isPrimary: true,
			pointerId: 1,
			pointerType: 'touch',
		};

		await slider.dispatchEvent('pointerdown', touch);
		await expect(overlay.locator('.pzm-scrub-readout')).toBeVisible();

		const seen = await bubble.evaluate(async (element) => {
			const visible: Array<string> = [];
			const strip = element.closest('pzm-wavestrip');
			const note = (): void => {
				visible.push(getComputedStyle(element).visibility);
			};

			strip?.querySelector('canvas')?.dispatchEvent(
				new PointerEvent('pointerup', {
					bubbles: true,
					pointerId: 1,
					pointerType: 'touch',
				}),
			);
			note();
			for (let frame = 0; frame < 30; frame += 1) {
				await new Promise((resolve) => requestAnimationFrame(resolve));
				note();
			}

			return [...new Set(visible)];
		});

		expect(seen).toEqual(['hidden']);
	});

	test('Enter on the strip opens a typed entry that shows and takes focus', async ({
		harness,
		page,
	}) => {
		const overlay = page.getByRole('dialog', { name: defaultLabels.nowPlaying });
		const slider = overlay.getByRole('slider', { name: defaultLabels.seek });
		const entry = overlay.locator('.pzm-progress-strip .pzm-wavestrip-entry');

		await harness.open({ query: { cued: 1 } });
		await page.getByRole('button', { name: 'Play long' }).click();
		await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
		await expect(slider).not.toHaveAttribute('aria-valuemax', '0');

		await slider.focus();
		await page.keyboard.press('Enter');
		await expect(entry).toBeVisible();
		await expect(entry).toBeFocused();
	});
});

test('a track with no cue points shows no Tracklist tab', async ({ harness, isMobile, page }) => {
	test.skip(isMobile, 'The phone overlay keeps its lists in a sheet');

	const overlay = page.getByRole('dialog', { name: defaultLabels.nowPlaying });

	await page.setViewportSize(columnsViewport);
	await harness.open();
	await page.getByRole('button', { name: 'Play long' }).click();
	await openOverlay(page);

	await expect(overlay.getByRole('tab', { name: defaultLabels.queue })).toBeVisible();
	await expect(overlay.getByRole('tab', { name: defaultLabels.tracklist })).toHaveCount(0);
});
