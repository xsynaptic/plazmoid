import type { Locator, Page } from '@playwright/test';

import { expect } from '@playwright/test';

import {
	alphaAt,
	alphasAt,
	canvasPixels,
	expectPixel,
	paintedColour,
	pixelAt,
	softPixel,
	tickColumn,
} from './canvas-probe.ts';
import { clear, systemColour } from './colour.ts';
import { boxOf, noForcedColours } from './pointer.ts';
import { hasState } from './state.ts';
import { strippedProject, test } from './stripped.ts';
import { setRootTheme } from './theme.ts';

// At DPR 2 the default 3px pitch and 0.33 gap make 6 device px a bar: 4 drawn, then 2 of gap
const pitch = 6;
const bar = 4;

test.use({ deviceScaleFactor: 2 });

async function openWavestrip(page: Page): Promise<{ canvas: Locator; wavestrip: Locator }> {
	await page.goto('/fixtures/');

	const wavestrip = page.locator('#wavestrip');
	const canvas = wavestrip.locator('canvas');

	// Out of view it holds its frames, and on a phone the fixture sits below the fold
	await canvas.scrollIntoViewIfNeeded();

	await expect.poll(() => alphaAt(canvas, 1)).toBe(255);

	return { canvas, wavestrip };
}

function readWidth(canvas: Locator): Promise<{ css: number; device: number }> {
	return canvas.evaluate((element) => {
		if (!(element instanceof HTMLCanvasElement)) throw new TypeError('Not a canvas');

		return { css: element.getBoundingClientRect().width, device: element.width };
	});
}

function setOnBox(page: Page, tokens: Record<string, string>): Promise<void> {
	return page.evaluate(async (entries) => {
		const box = document.querySelector<HTMLElement>('#wavestrip-box');

		for (const [name, value] of entries) box?.style.setProperty(name, value);
		for (let frame = 0; frame < 2; frame += 1) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
	}, Object.entries(tokens));
}

test(
	'the wavestrip paints its bars on the device grid in the lit and wave colours, and repaints when either changes',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { canvas } = await openWavestrip(page);

		await test.step('the canvas backs every device pixel, bars and gaps land where the grid puts them, and the played side paints the lit colour and the rest the wave colour', async () => {
			const { css, device } = await readWidth(canvas);
			const edgeBar = Math.floor(device / 2 / pitch);
			const [inBar, inGap, played, unplayed] = await canvasPixels(canvas, [
				10 * pitch + 1,
				10 * pitch + bar,
				(edgeBar - 4) * pitch + 1,
				(edgeBar + 4) * pitch + 1,
			]);
			const lit = await canvas.evaluate((element) =>
				getComputedStyle(element).getPropertyValue('--_pzm-lit'),
			);
			const wave = await canvas.evaluate((element) => {
				const style = getComputedStyle(element);

				return style
					.getPropertyValue('--_pzm-wavestrip-wave')
					.replaceAll('currentcolor', () => style.color);
			});

			expect.soft(Math.abs(device - css * 2)).toBeLessThanOrEqual(1);
			expect.soft(inBar?.[3]).toBe(255);
			expect.soft(inGap?.[3]).toBe(0);
			softPixel(played, await paintedColour(canvas, lit));
			softPixel(unplayed, await paintedColour(canvas, wave));
		});

		await test.step('a lit colour set on an ancestor repaints within two frames, as does a text colour, which the wave is mixed from', async () => {
			const { device } = await readWidth(canvas);

			await setOnBox(page, { '--pzm-lit': '#0080ff' });
			softPixel(await pixelAt(canvas, 1), [0, 128, 255, 255]);

			await setOnBox(page, { color: '#0080ff' });

			const unlit = await canvas.evaluate((element) =>
				getComputedStyle(element).getPropertyValue('--_pzm-unlit'),
			);

			softPixel(
				await pixelAt(canvas, (Math.floor(device / 2 / pitch) + 4) * pitch + 1),
				await paintedColour(canvas, `color-mix(in oklab, #0080ff 30%, ${unlit})`),
			);
		});
	},
);

test(
	'where a canvas parses no `color-mix()`, the unplayed bars still paint the wave colour',
	{ tag: '@stripped' },
	async ({ page }, testInfo) => {
		test.skip(
			testInfo.project.name !== strippedProject,
			'Every canvas outside the stripped project parses color-mix()',
		);

		const { canvas } = await openWavestrip(page);
		const { device } = await readWidth(canvas);
		const wave = await canvas.evaluate((element) => {
			const probe = document.createElement('span');

			probe.style.color = 'var(--_pzm-wavestrip-wave)';
			element.after(probe);

			const { color } = getComputedStyle(probe);

			probe.remove();

			return color;
		});

		softPixel(
			await pixelAt(canvas, (Math.floor(device / 2 / pitch) + 4) * pitch + 1),
			await paintedColour(canvas, wave),
		);
	},
);

test(
	'empty peaks draw a plain groove, set the empty state, and a ratio of 0 draws nothing',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { canvas, wavestrip } = await openWavestrip(page);
		const { device } = await readWidth(canvas);
		const middle = Math.floor(device / 2);

		await wavestrip.evaluate((element) => {
			Object.assign(element, { peaks: [] });
		});

		const alphaNearTop = async (): Promise<number | undefined> => {
			const [pixel] = await canvasPixels(canvas, [middle], 0.1);

			return pixel?.[3];
		};

		await expect
			.poll(async () => [await alphaNearTop(), await alphaAt(canvas, middle)])
			.toEqual([0, 255]);
		expect(await hasState(wavestrip, 'empty')).toBe(true);

		await wavestrip.evaluate((element) => {
			element.style.setProperty('--pzm-wavestrip-groove-ratio', '0');
			element.toggleAttribute('dimmed', true);
		});
		await expect.poll(() => alphaAt(canvas, middle)).toBe(0);
	},
);

test(
	'a groove size sets the empty groove in CSS pixels, whatever the ratio',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { canvas, wavestrip } = await openWavestrip(page);
		const { device } = await readWidth(canvas);
		const alphaAtRow = async (rowFraction: number): Promise<number | undefined> => {
			const [pixel] = await canvasPixels(canvas, [Math.floor(device / 2)], rowFraction);

			return pixel?.[3];
		};

		// 20px of a 44.8px wave reaches a row the default 0.15 ratio leaves clear
		await wavestrip.evaluate((element) => {
			element.style.setProperty('--pzm-wavestrip-groove-size', '20px');
			element.toggleAttribute('dimmed', true);
			Object.assign(element, { peaks: [] });
		});

		await expect
			.poll(async () => [await alphaAtRow(0.2), await alphaAtRow(0.35)])
			.toEqual([0, 255]);
	},
);

test(
	'a tint mixes over each state by its amount in OKLCH, repaints on an amount, and draws flat when dimmed',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { canvas, wavestrip } = await openWavestrip(page);
		const tint = 'oklch(0.7 0.12 150)';
		// These are true greys because browsers disagree about the hue of a near-grey in an OKLCH mix
		const [unplayed, buffered, lit] = ['rgb(90 90 90)', 'rgb(150 150 150)', 'oklch(0.75 0.15 70)'];

		await wavestrip.evaluate(
			(host: HTMLElementTagNameMap['pzm-wavestrip'], colours) => {
				const [stop, wave, loaded, played] = colours;
				const levels = new Uint8Array(400 * 2);

				for (let row = 0; row < 400; row += 1) levels.set([200, 100], row * 2);
				host.style.setProperty('--pzm-wavestrip-tint-palette', stop);
				host.style.setProperty('--pzm-unplayed', wave);
				host.style.setProperty('--pzm-buffered', loaded);
				host.style.setProperty('--pzm-lit', played);
				host.peaks = Array.from({ length: 400 }, () => 1);
				host.bands = { bandCount: 2, levels, medians: [150, 150], minDecibels: -48 };
				host.value = host.max * 0.25;
				host.buffered = [[0, host.max * 0.6]];
				host.style.setProperty('--pzm-wavestrip-tint-hue', 'spectral');
			},
			[tint, unplayed, buffered, lit] as const,
		);

		const { device } = await readWidth(canvas);
		const columns = [0.1, 0.4, 0.8].map(
			(proportion) => Math.floor((proportion * device) / pitch) * pitch + 1,
		);
		const zones = (): Promise<Array<[number, number, number, number] | undefined>> =>
			canvasPixels(canvas, columns);

		await expect(async () => {
			const [playedBar, bufferedBar, aheadBar] = await zones();

			expectPixel(playedBar, await paintedColour(canvas, lit));
			expectPixel(bufferedBar, await paintedColour(canvas, tint));
			expectPixel(aheadBar, await paintedColour(canvas, tint));
		}).toPass();
		await wavestrip.evaluate((host) => {
			host.style.setProperty('--pzm-wavestrip-tint-amount', '0.6');
		});
		await expect(async () => {
			const bars = await zones();

			expectPixel(
				bars[2],
				await paintedColour(canvas, `color-mix(in oklch, ${unplayed} 40%, ${tint})`),
			);
		}).toPass();
		await wavestrip.evaluate((host) => {
			host.style.setProperty('--pzm-wavestrip-played-tint-amount', '0.5');
		});
		await expect(async () => {
			const [playedBar] = await zones();

			// The blend takes its hue and lightness from an OKLab mix, and its chroma is the mean of 0.15 and 0.12
			expectPixel(
				playedBar,
				await paintedColour(
					canvas,
					`oklch(from color-mix(in oklab, ${lit} 50%, ${tint}) l 0.135 h)`,
				),
			);
		}).toPass();
		await wavestrip.evaluate((host) => {
			host.setAttribute('dimmed', '');
		});
		await expect(async () => {
			const [, bufferedBar, aheadBar] = await zones();

			expectPixel(bufferedBar, await paintedColour(canvas, buffered));
			expectPixel(aheadBar, await paintedColour(canvas, unplayed));
		}).toPass();
	},
);

test(
	'with fill, the strip takes its row and its ratios follow the height, while a marker size holds the markers still and sets their lanes',
	{ tag: '@mobile' },
	async ({ page }) => {
		await page.goto('/fixtures/');

		const strip = page.locator('#wavestrip-fill .pzm-wavestrip');
		const pointMarkers = page.locator('#wavestrip-fill .pzm-wavestrip-marker');

		await strip.scrollIntoViewIfNeeded();
		await expect(strip).toHaveCSS('block-size', '96px');
		await expect(strip).toHaveCSS('--_pzm-wavestrip-size', '96px');
		await expect(pointMarkers.first()).toHaveCSS('inline-size', '4px');

		// 6.7px apart: one lane for 4px markers, where the 96px strip's own 6.2px markers would take two
		const tops = await pointMarkers.evaluateAll((parts) =>
			parts.map((part) => getComputedStyle(part).top),
		);

		expect(tops).toEqual(['0px', '0px']);

		await page.locator('#wavestrip-fill-box').evaluate((box) => {
			box.style.setProperty('height', '48px');
		});
		await expect(strip).toHaveCSS('block-size', '48px');
		await expect(strip).toHaveCSS('--_pzm-wavestrip-size', '48px');
		await expect(pointMarkers.first()).toHaveCSS('inline-size', '4px');
	},
);

test('ticks paint at both edges over the bars and the played fill, still paint with no bars, and none once turned off', async ({
	page,
}) => {
	const { canvas, wavestrip } = await openWavestrip(page);
	const [minor, major] = [
		await paintedColour(canvas, 'rgb(0 200 0)'),
		await paintedColour(canvas, 'rgb(200 0 0)'),
	];
	const columns = await Promise.all(
		[30, 120, 270].map((seconds) => tickColumn(canvas, { duration: 300, seconds })),
	);
	const expectTicks = async (): Promise<void> => {
		for (const row of [0.01, 0.99]) {
			const [played, playedMajor, unplayed] = await canvasPixels(canvas, columns, row);

			expectPixel(played, minor);
			expectPixel(playedMajor, major);
			expectPixel(unplayed, minor);
		}
	};

	await wavestrip.evaluate((host) => {
		host.style.setProperty('--pzm-wavestrip-tick-minor', 'rgb(0 200 0)');
		host.style.setProperty('--pzm-wavestrip-tick-major', 'rgb(200 0 0)');
		host.style.setProperty('--pzm-wavestrip-ticks', 'both');
	});
	await expect(expectTicks).toPass();

	await wavestrip.evaluate((host: HTMLElementTagNameMap['pzm-wavestrip']) => {
		host.style.setProperty('--pzm-wavestrip-groove-ratio', '0');
		host.peaks = undefined;
	});
	await expect(async () => {
		expect(await alphaAt(canvas, 1)).toBe(0);
		await expectTicks();
	}).toPass();

	await wavestrip.evaluate((host) => {
		host.style.setProperty('--pzm-wavestrip-ticks', 'none');
	});
	await expect(async () => {
		expect(await alphasAt(canvas, columns, 0.99)).toEqual([0, 0, 0]);
	}).toPass();
});

test('a theme on the root sets the tint, the surface a state mixes over, the bar pitch and the marker lanes, and each change repaints alone', async ({
	page,
}) => {
	const { canvas, wavestrip } = await openWavestrip(page);

	await page.addStyleTag({
		content: `
			:root[data-test-theme] #wavestrip-box {
				--pzm-wavestrip-tint-hue: spectral;
				--pzm-wavestrip-tint-palette: oklch(0.7 0.12 150);
				--pzm-unlit: oklch(0.3 0 0);
			}
			:root:not([data-test-theme='dark']) #wavestrip-box {
				--pzm-unlit: oklch(0.95 0 0);
			}
			:root:is([data-test-theme='warm'], [data-test-theme='fine']) #wavestrip-box {
				--pzm-wavestrip-tint-palette: oklch(0.6 0.15 30);
			}
			:root[data-test-theme='fine'] #wavestrip-box {
				--pzm-wavestrip-bar-pitch: 6px;
				--pzm-wavestrip-marker-size: 1px;
				--pzm-wavestrip-marker-edge-width: 0px;
			}
		`,
	});
	await wavestrip.evaluate((host: HTMLElementTagNameMap['pzm-wavestrip']) => {
		const levels = new Uint8Array(400 * 2);

		for (let row = 0; row < 400; row += 1) levels.set([200, 100], row * 2);
		host.style.setProperty('--pzm-unplayed', 'rgb(90 90 90 / 50%)');
		host.style.setProperty('--pzm-buffered', 'rgb(150 150 150)');
		host.style.setProperty('--pzm-wavestrip-tint-amount', '0.5');
		host.peaks = Array.from({ length: 400 }, () => 1);
		host.bands = { bandCount: 2, levels, medians: [150, 150], minDecibels: -48 };
		host.buffered = [];
		host.value = 0;
	});

	const { device } = await readWidth(canvas);
	const column = Math.floor(device / 2 / pitch) * pitch + 1;
	type Read = Awaited<ReturnType<typeof pixelAt>>;
	const changesFrom = async (before: Read): Promise<Read> => {
		let after: Read;

		await expect(async () => {
			after = await pixelAt(canvas, column);
			expect(after).not.toEqual(before);
		}).toPass();

		return after;
	};
	const runs = async (): Promise<number> => {
		const columns = Array.from({ length: device }, (_column, index) => index);
		const pixels = await canvasPixels(canvas, columns);
		const paintedColumns = pixels.map((pixel) => pixel[3] > 0);

		return paintedColumns.filter((painted, index) => painted && paintedColumns[index - 1] !== true)
			.length;
	};
	const secondLane = (): Promise<string> =>
		wavestrip
			.locator('.pzm-wavestrip-marker')
			.nth(1)
			.evaluate((part) => part.style.getPropertyValue('--_pzm-marker-lane'));

	await expect.poll(() => pixelAt(canvas, column)).toBeDefined();

	let pixel = await pixelAt(canvas, column);

	await setRootTheme(page, 'dark');
	pixel = await changesFrom(pixel);
	await setRootTheme(page, 'light');
	pixel = await changesFrom(pixel);
	await setRootTheme(page, 'warm');
	await changesFrom(pixel);

	const barsBefore = await runs();

	expect(await secondLane()).toBe('1');
	await setRootTheme(page, 'fine');
	await expect.poll(runs).toBeLessThan(barsBefore * 0.6);
	await expect.poll(secondLane).toBe('0');
});

test('the hover readout opens over the pointer, Escape dismisses it, and a long one stays inside the strip on glass of its own colour', async ({
	isMobile,
	page,
}) => {
	test.skip(isMobile, 'Touch shows the readout only once a drag reveals it');

	const { canvas, wavestrip } = await openWavestrip(page);
	const readout = wavestrip.locator('.pzm-wavestrip-readout');

	await test.step('the hover readout opens over the pointer, and Escape dismisses it', async () => {
		const box = await boxOf(canvas);
		const pointerX = box.x + box.width / 4;

		await page.mouse.move(pointerX, box.y + box.height / 2);
		await expect(readout).toBeVisible();

		const bubble = await readout.boundingBox();

		expect(Math.abs((bubble?.x ?? 0) + (bubble?.width ?? 0) / 2 - pointerX)).toBeLessThanOrEqual(
			1.5,
		);

		await page.keyboard.press('Escape');
		await expect(readout).toBeHidden();

		await page.mouse.move(pointerX + 10, box.y + box.height / 2);
		await expect(readout).toBeHidden();
	});

	await test.step('a long readout stays inside the strip at both ends, on one line and on glass of its own colour, and an empty string hides it', async () => {
		const strip = await boxOf(wavestrip.locator('.pzm-wavestrip'));
		const middle = strip.y + strip.height / 2;

		// Escape holds the readout off until the pointer leaves the strip
		await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height + 60);
		await wavestrip.evaluate((element) => {
			element.style.setProperty('--pzm-glass', 'transparent');
			element.style.setProperty('--pzm-readout-glass', 'rgb(10 20 30)');
			Object.assign(element, { formatValue: () => '1:15 A title far longer than any number' });
		});
		await page.mouse.move(strip.x + 14, middle);
		await expect(readout).toBeVisible();

		const atStart = await readout.boundingBox();

		expect(atStart?.x).toBeCloseTo(strip.x, 0);

		await page.mouse.move(strip.x + strip.width - 14, middle);

		const atEnd = await readout.boundingBox();

		expect((atEnd?.x ?? 0) + (atEnd?.width ?? 0)).toBeCloseTo(strip.x + strip.width, 0);

		await page.mouse.move(strip.x + strip.width / 2, middle);

		const look = await readout.evaluate((bubble) => ({
			fill: getComputedStyle(bubble).backgroundColor,
			isOneLine: bubble.scrollHeight <= bubble.clientHeight,
		}));

		expect(look).toEqual({ fill: 'rgb(10, 20, 30)', isOneLine: true });

		await wavestrip.evaluate((element) => {
			Object.assign(element, { formatValue: () => '' });
		});
		await page.mouse.move(strip.x + strip.width / 2 + 10, middle);
		await expect(readout).toBeHidden();
	});
});

test('a press reports dragging by its first input, and the hovered value returns on a release inside', async ({
	isMobile,
	page,
}) => {
	test.skip(isMobile, 'Touch reports no hovered value');

	const { canvas, wavestrip } = await openWavestrip(page);
	const box = await boxOf(canvas);

	const read = (name: 'hoverValue' | 'value'): Promise<unknown> =>
		wavestrip.evaluate((element, property) => {
			const value: unknown = Reflect.get(element, property);

			return value;
		}, name);
	const x = box.x + box.width / 4;
	const y = box.y + box.height / 2;

	await wavestrip.evaluate((element) => {
		element.addEventListener(
			'input',
			() => {
				element.dataset.pressed = String(
					element.querySelector(':scope > [data-pzm-dragging]') !== null,
				);
			},
			{ once: true },
		);
	});
	await page.mouse.move(x, y);
	await page.mouse.down();
	expect(await wavestrip.getAttribute('data-pressed')).toBe('true');
	expect(await read('hoverValue')).toBeUndefined();

	await page.mouse.up();
	expect(await read('hoverValue')).toBe(await read('value'));

	await page.mouse.down();
	await page.mouse.move(x + 20, box.y + box.height + 30, { steps: 2 });
	await page.mouse.up();
	expect(await read('hoverValue')).toBeUndefined();
});

async function pressBy(page: Page, marker: Locator, by: { x: number; y: number }): Promise<void> {
	const box = await boxOf(marker);

	await page.mouse.click(box.x + box.width / 2 + by.x, box.y + box.height / 2 + by.y);
}

function readValue(wavestrip: Locator): Promise<number> {
	return wavestrip.evaluate((element) => ('value' in element ? Number(element.value) : NaN));
}

function startsAt(wavestrip: Locator, point: { x: number; y: number }): Promise<Array<number>> {
	return wavestrip.evaluate((element, { x, y }) => {
		const { markersFromPoint } = element as unknown as {
			markersFromPoint: (clientX: number, clientY: number) => Array<{ start: number }>;
		};

		return markersFromPoint.call(element, x, y).map(({ start }) => start);
	}, point);
}

test(
	'a press on a point marker snaps to it in whichever lane it sits, as markersFromPoint names it, and a press below one seeks to where it lands',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { wavestrip } = await openWavestrip(page);
		const pointMarkers = wavestrip.locator('.pzm-wavestrip-marker');

		await test.step('a press on a point marker snaps to it, in whichever lane it sits, and a press below one seeks to where it lands', async () => {
			const [first, second] = await Promise.all([
				pointMarkers.nth(0).boundingBox(),
				pointMarkers.nth(1).boundingBox(),
			]);

			expect(second?.y).toBeGreaterThan((first?.y ?? 0) + (first?.height ?? 0));

			await pressBy(page, pointMarkers.nth(0), { x: -3, y: 0 });
			expect(await readValue(wavestrip)).toBe(60);

			await pressBy(page, pointMarkers.nth(1), { x: 3, y: 0 });
			expect(await readValue(wavestrip)).toBe(62);

			await pressBy(page, pointMarkers.nth(0), { x: -3, y: 20 });

			const value = await readValue(wavestrip);

			expect(value).toBeGreaterThan(55);
			expect(value).toBeLessThan(59);
		});

		await test.step("markersFromPoint at a point marker's center names it first, in whichever lane it sits, and a press there seeks to it", async () => {
			for (const [index, starts] of [[60, 62], [62, 60], [240]].entries()) {
				const box = await boxOf(pointMarkers.nth(index));
				const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

				expect(await startsAt(wavestrip, center)).toEqual(starts);

				await page.mouse.click(center.x, center.y);
				expect(await readValue(wavestrip)).toBe(starts[0]);
			}

			const strip = await boxOf(wavestrip.locator('canvas'));

			expect(
				await startsAt(wavestrip, {
					x: strip.x + strip.width * 0.55,
					y: strip.y + strip.height / 2,
				}),
			).toEqual([150]);
			expect(
				await startsAt(wavestrip, { x: strip.x + strip.width * 0.55, y: strip.y - 2 }),
			).toEqual([]);
		});
	},
);

async function hostDrawnMarker(
	page: Page,
): Promise<{ colour: string; drop: string; fill: string }> {
	const { wavestrip } = await openWavestrip(page);

	await wavestrip.evaluate((element) => {
		if (!(element instanceof HTMLElement)) return;

		element.style.setProperty('--pzm-marker-cue', 'rgb(10 20 30)');
		element.style.setProperty('--pzm-wavestrip-marker-edge', 'rgb(1 2 3)');
		element.style.setProperty('--pzm-wavestrip-marker-edge-width', '1px');
		Object.assign(element, {
			markers: [{ kind: 'cue', start: 100 }],
			renderMarker: (_marker: unknown, markerElement: HTMLElement) => {
				markerElement.textContent = '▲';
			},
		});
	});

	return wavestrip.locator('.pzm-wavestrip-marker').evaluate((markerElement) => {
		const style = getComputedStyle(markerElement);

		return { colour: style.color, drop: style.boxShadow, fill: style.backgroundColor };
	});
}

test("a marker the host draws paints no fill or edge of its own, and its text colour is the kind's", async ({
	page,
}) => {
	const drawn = await hostDrawnMarker(page);

	expect(drawn.fill).toMatch(clear);
	expect(drawn.drop).toBe('none');
	expect(drawn.colour).toBe('rgb(10, 20, 30)');
});

test('in forced colours a marker the host draws takes the system text colour', async ({
	browserName,
	page,
}) => {
	test.skip(browserName === 'webkit', noForcedColours);
	await page.emulateMedia({ forcedColors: 'active' });

	const drawn = await hostDrawnMarker(page);

	expect(drawn.fill).toMatch(clear);
	expect(drawn.drop).toMatch(clear);
	expect(drawn.colour).toBe(await systemColour(page, 'CanvasText'));
});

test("a paint token on the root paints each marker in its own kind's colour, and a dimmed one in its faded colour", async ({
	page,
}) => {
	const { wavestrip } = await openWavestrip(page);

	await page.addStyleTag({
		content: `:root {
			--pzm-marker-cue: rgb(200 0 0);
			--pzm-marker-drop: rgb(0 0 200);
			--pzm-wavestrip-marker-paint: radial-gradient(currentcolor, currentcolor);
			--pzm-wavestrip-marker-shadow: 0 0 0 1px currentcolor;
		}`,
	});
	await wavestrip.evaluate((element) => {
		Object.assign(element, {
			markers: [
				{ kind: 'cue', start: 60 },
				{ kind: 'drop', start: 150 },
				{ dimmed: true, kind: 'cue', start: 240 },
			],
		});
	});

	const painted = await wavestrip.locator('.pzm-wavestrip-marker').evaluateAll((markers) =>
		markers.map((marker) => {
			const style = getComputedStyle(marker);

			return { image: style.backgroundImage, shadow: style.boxShadow };
		}),
	);

	expect(painted).toHaveLength(3);

	const [cue, drop, dimmed] = painted;

	expect.soft(cue?.image).toContain('rgb(200, 0, 0)');
	expect.soft(drop?.image).toContain('rgb(0, 0, 200)');
	expect.soft(cue?.shadow).toContain('rgb(200, 0, 0)');
	expect.soft(dimmed?.image).not.toBe(cue?.image);
	expect.soft(dimmed?.image).toMatch(/0\.45\)/);
});
