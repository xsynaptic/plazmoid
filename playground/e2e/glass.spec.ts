import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { mouseOnly } from './pointer.ts';

function readGlass(page: Page): Promise<{ bloom: string; breath: string }> {
	return page.locator('#screen').evaluate((glass) => {
		const before = getComputedStyle(glass, '::before');

		return {
			bloom: before.content,
			breath: before.animationName,
		};
	});
}

function readFont(target: Locator): Promise<string> {
	return target.evaluate((element) => getComputedStyle(element).fontFamily);
}

function readSelectionColour(target: Locator): Promise<string> {
	return target.evaluate((element) => getComputedStyle(element, '::selection').color);
}

interface Depth {
	center: string;
	glass: string;
	shadowAlphas: Array<number>;
}

function readDepth(readout: Locator): Promise<Depth> {
	return readout.evaluate((element) => {
		const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
		if (!context) throw new Error('No 2d context');

		const styles = getComputedStyle(element);
		const [center, glass] = styles.backgroundImage.match(/[a-z]+\([^()]*\)/g) ?? [];
		if (center === undefined || glass === undefined) throw new Error('The fill has no two stops');

		const paint = (colour: string): string => {
			context.clearRect(0, 0, 1, 1);
			context.fillStyle = colour;
			context.fillRect(0, 0, 1, 1);

			return context.getImageData(0, 0, 1, 1).data.join(' ');
		};
		const shadows = styles.boxShadow.match(/[a-z]+\([^)]*\)/g) ?? [];

		return {
			center: paint(center),
			glass: paint(glass),
			shadowAlphas: shadows.map((colour) => {
				const parts = colour.slice(colour.indexOf('(') + 1, -1).split(/[,/]/);

				return colour.includes('/') || parts.length === 4 ? Number(parts.at(-1)) : 1;
			}),
		};
	});
}

function sizeOf(
	page: Page,
	selector: string,
): Promise<{ height: number; row: number | undefined; width: number }> {
	return page.locator(selector).evaluate((screen) => {
		const { height, width } = screen.getBoundingClientRect();

		return { height, row: screen.parentElement?.clientWidth, width };
	});
}

test('glass breathes only while hovered, and holds still under reduced motion', async ({
	isMobile,
	page,
}) => {
	test.skip(isMobile, mouseOnly);

	await page.goto('/fixtures/');
	expect(await readGlass(page)).toMatchObject({ breath: 'none' });

	await page.locator('#screen').hover();
	expect(await readGlass(page)).toMatchObject({ breath: 'pzm-glass-breathe' });

	await page.emulateMedia({ reducedMotion: 'reduce' });
	expect(await readGlass(page)).toMatchObject({ breath: 'none' });
});

test('the texture token at 0 on an ancestor drops the bloom, and forced colours draw no texture', async ({
	page,
}) => {
	await page.goto('/fixtures/');
	await page.addStyleTag({ content: ':root { --pzm-glass-texture: 0; }' });

	const bloom = await page
		.locator('#screen')
		.evaluate((glass) => getComputedStyle(glass, '::before').opacity);

	expect(bloom).toBe('0');

	await page.emulateMedia({ forcedColors: 'active' });

	const forced = await readGlass(page);

	expect(forced.bloom).toBe('none');
});

test(
	'a readout takes the glass font, and a screen is cut from glass, sized like a div and filled by a strip',
	{ tag: '@mobile' },
	async ({ page }) => {
		await page.goto('/fixtures/');

		await test.step('--pzm-glass-font reaches the readout and its entry; unset, the readout inherits', async () => {
			const host = page.locator('#level');
			const readout = host.locator('.pzm-dial-readout');

			await host.evaluate((element) => {
				element.style.fontFamily = 'serif';
			});
			expect.soft(await readFont(readout)).toBe('serif');

			await host.evaluate((element) => {
				element.style.setProperty('--pzm-glass-font', 'monospace');
			});
			expect.soft(await readFont(readout)).toBe('monospace');
			expect.soft(await readFont(host.locator('.pzm-dial-entry'))).toBe('monospace');
		});

		await test.step('--pzm-entry-selection colours the selected text of an entry; unset, it is the lit colour', async () => {
			const host = page.locator('#level');
			const entry = host.locator('.pzm-dial-entry');

			await host.evaluate((element) => {
				element.style.setProperty('--pzm-lit', 'rgb(4, 5, 6)');
			});
			expect.soft(await readSelectionColour(entry)).toBe('rgb(4, 5, 6)');

			await host.evaluate((element) => {
				element.style.setProperty('--pzm-entry-selection', 'rgb(1, 2, 3)');
			});
			expect.soft(await readSelectionColour(entry)).toBe('rgb(1, 2, 3)');
		});

		await test.step('a screen is sized like a div: it fills a block, hugs in a flex row and grows with what it holds', async () => {
			const hugging = await sizeOf(page, '#screen');
			const tall = await sizeOf(page, '#screen-tall');
			const block = await sizeOf(page, '#screen-block');

			expect.soft(block.width).toBe(block.row);
			expect.soft(block.height).toBe(40);
			expect.soft(hugging.height).toBe(40);
			expect.soft(hugging.width).toBeGreaterThan(20);
			expect.soft(hugging.width).toBeLessThan(120);
			expect.soft(tall.width).toBe(80);
			expect.soft(tall.height).toBeGreaterThan(60);
		});

		await test.step('a strip that fills a screen with a height takes its content box, and keeps it', async () => {
			const screen = page.locator('#screen-strip');

			await screen.scrollIntoViewIfNeeded();
			await expect.soft(screen.locator('canvas')).toBeVisible();

			const readBoxes = () =>
				screen.evaluate(async (glass) => {
					for (let frame = 0; frame < 10; frame++) {
						await new Promise((resolve) => {
							requestAnimationFrame(resolve);
						});
					}

					const strip = glass.querySelector('.pzm-wavestrip');
					if (!strip) throw new Error('The screen holds no strip');

					const style = getComputedStyle(glass);
					const outer = glass.getBoundingClientRect();
					const inner = strip.getBoundingClientRect();
					const edge = glass.clientTop + Number(style.paddingTop.replace('px', ''));

					return {
						content: [
							outer.x + edge,
							outer.y + edge,
							outer.width - 2 * edge,
							outer.height - 2 * edge,
						],
						row: glass.parentElement?.clientWidth,
						strip: [inner.x, inner.y, inner.width, inner.height],
					};
				});
			const first = await readBoxes();

			expect.soft(first.content.slice(2)).toEqual([(first.row ?? 0) - 8, 72]);
			expect.soft(first.strip).toEqual(first.content);
			expect.soft(await readBoxes()).toEqual(first);
		});

		await test.step('a screen sizes every edge from its token', async () => {
			const readBox = () =>
				page.locator('#screen').evaluate((screen) => {
					const style = getComputedStyle(screen);
					const box = screen.getBoundingClientRect();

					return [box.height, style.paddingTop, style.borderTopLeftRadius].join(' ');
				});

			expect.soft(await readBox()).toBe('40 4px 6px');

			await page.locator('#screen').evaluate((screen) => {
				screen.style.setProperty('--pzm-screen-size', '5rem');
			});
			expect.soft(await readBox()).toBe('80 8px 12px');
		});
	},
);

test("a readout's depth is its own token, and a screen's glass depth stays out of it", async ({
	page,
}) => {
	await page.goto('/fixtures/');

	await test.step('--pzm-readout-depth at 0 drops the shadow, the shine and the lighter center of a readout; unset, it has all three', async () => {
		const host = page.locator('#level');
		const readout = host.locator('.pzm-dial-readout');
		const modelled = await readDepth(readout);

		expect.soft(modelled.shadowAlphas).toHaveLength(2);
		for (const alpha of modelled.shadowAlphas) expect.soft(alpha).toBeGreaterThan(0);
		expect.soft(modelled.center).not.toBe(modelled.glass);

		await host.evaluate((element) => {
			element.style.setProperty('--pzm-readout-depth', '0');
		});

		const flat = await readDepth(readout);

		expect.soft(flat.shadowAlphas).toEqual([0, 0]);
		expect.soft(flat.center).toBe(flat.glass);
	});

	await test.step('a screen with no glass depth leaves the readout of a dial inside it alone', async () => {
		const inside = await readDepth(page.locator('#glass-dial .pzm-dial-readout'));

		expect.soft(inside.center).not.toBe(inside.glass);
	});
});

test('a screen with no glass depth leaves the well of a button inside it alone', async ({
	page,
}) => {
	await page.goto('/fixtures/');

	const wellOf = (host: string): Promise<string> =>
		page.locator(`${host} .pzm-button`).evaluate((button) => getComputedStyle(button).boxShadow);
	const inside = await wellOf('#glass-button');

	expect(inside).toMatch(/[1-9]\d*(\.\d+)?px/);
	expect(inside).toBe(await wellOf('#next'));
});

test('the text on a screen can be selected', async ({ isMobile, page }) => {
	test.skip(isMobile, mouseOnly);

	await page.goto('/fixtures/');

	// The middle of `440 Hz` is its space, so the press lands on the first figure
	const figure = await page.locator('#screen').evaluate((screen) => {
		const text = document.createRange();

		text.selectNodeContents(screen);

		const { height, left, top } = text.getBoundingClientRect();

		return { x: left + 3, y: top + height / 2 };
	});

	await page.mouse.dblclick(figure.x, figure.y);

	expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe('440');
});

test('a padded screen draws its inset under its content and a flush one over it', async ({
	page,
}) => {
	await page.goto('/fixtures/');

	const readInsets = (ratio: string) =>
		page.locator('#screen').evaluate((screen, inset) => {
			screen.style.setProperty('--pzm-relief', '1');
			screen.style.setProperty('--pzm-screen-inset-ratio', inset);

			const [box = [], after = []] = [
				getComputedStyle(screen).boxShadow,
				getComputedStyle(screen, '::after').boxShadow,
			].map((shadow) =>
				shadow
					.split(/,(?![^(]*\))/)
					.filter((layer) => layer.includes('inset'))
					.map((layer) => Number(/\/ ([\d.]+)\)/.exec(layer)?.[1] ?? 1)),
			);

			return { after, box };
		}, ratio);

	const padded = await readInsets('0.1');

	expect.soft(padded.box.length).toBeGreaterThan(0);
	expect.soft(Math.min(...padded.box)).toBeGreaterThan(0);
	expect.soft(padded.after.every((alpha) => alpha === 0)).toBe(true);

	const flush = await readInsets('0');

	expect.soft(flush.box.every((alpha) => alpha === 0)).toBe(true);
	expect.soft(flush.after.length).toBeGreaterThan(0);
	expect.soft(Math.min(...flush.after)).toBeGreaterThan(0);
});

test("a screen's curve shades its face along the light, turned round when the glass is domed", async ({
	page,
}) => {
	await page.goto('/fixtures/');

	const readShading = (curve: string) =>
		page.locator('#screen').evaluate((screen, value) => {
			screen.style.setProperty('--pzm-glass-curve', value);

			const shading = /linear-gradient\((\d+(?:\.\d+)?)deg, ([^)]+\))/.exec(
				getComputedStyle(screen).backgroundImage,
			);

			return { angle: Number(shading?.[1]), shade: shading?.[2] ?? '' };
		}, curve);

	const recessed = await readShading('1');
	const domed = await readShading('-1');
	const flat = await readShading('0');

	expect.soft(recessed.angle).toBe(163);
	expect.soft(recessed.shade).toMatch(/srgb 0 0 0 \/ 0\.3\)/);
	expect.soft(domed.angle).toBe(343);
	expect.soft(domed.shade).toBe(recessed.shade);
	expect.soft(flat.shade).toMatch(/\/ 0\)/);
});
