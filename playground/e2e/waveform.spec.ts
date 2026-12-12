import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

import {
	alphaAt,
	alphasAt,
	canvasPixels,
	expectPixel,
	middleOf,
	paintedColour,
	pixelAt,
	tickColumn,
} from './canvas-probe.ts';

type Pixel = [number, number, number, number];
import { drag, mouseOnly } from './pointer.ts';
import { setRootTheme } from './theme.ts';

test.use({ deviceScaleFactor: 2 });

async function openWaveform(page: Page): Promise<{ canvas: Locator; waveform: Locator }> {
	await page.goto('/fixtures/');

	const waveform = page.locator('#waveform');
	const canvas = waveform.locator('canvas');

	// Out of view it holds its frames, and on a phone the fixture sits below the fold
	await canvas.scrollIntoViewIfNeeded();
	await expect.poll(async () => alphaAt(canvas, await middleOf(canvas))).toBe(255);

	return { canvas, waveform };
}

async function upperRow(canvas: Locator): Promise<string> {
	const width = await canvas.evaluate((element) =>
		element instanceof HTMLCanvasElement ? element.width : 0,
	);
	const columns = Array.from({ length: Math.floor(width / 2) }, (_column, index) => index * 2);

	return String(await canvasPixels(canvas, columns, 0.3));
}

function readPlayhead(waveform: Locator): Promise<string> {
	return waveform
		.locator('.pzm-waveform-playhead')
		.evaluate((line) => getComputedStyle(line).translate);
}

// Full-scale peaks fill every row but the margins, and half-scale RMS draws a body across about the middle half
async function fillWaveform(waveform: Locator, rmsSeconds = 0): Promise<void> {
	await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform'], pairs) => {
		if (!host.source) throw new Error('No source');

		host.style.setProperty('--pzm-waveform-edge-shade', 'initial');
		host.source = {
			...host.source,
			peaks: {
				pairsPerSecond: 10,
				...(pairs > 0 ? { rms: new Int8Array(pairs).fill(64) } : {}),
				samples: Int8Array.from({ length: 6000 }, (_sample, index) => (index % 2 ? 127 : -128)),
			},
		};
	}, rmsSeconds * 10);
}

// These stay inside sRGB at every step toward either test surface, so the browser's conversion and the control's agree
const bassStop = 'oklch(0.6 0.08 30)';
const highsStop = 'oklch(0.62 0.08 250)';

// The share of the way from a colour's lightness to the surface's that the peaks zone moves
function towardSurface(colour: string, [depth, surface]: [number, number]): string {
	return `oklch(from ${colour} calc(l + ${String(depth)} * (${String(surface)} - l)) c h)`;
}

// The bass leads until 148.5 seconds, both bands are silent until 149.5, and the highs lead after that
async function bandWaveform(waveform: Locator, rmsSeconds = 0): Promise<void> {
	await fillWaveform(waveform, rmsSeconds);
	await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
		if (!host.source) throw new Error('No source');

		const levels = new Uint8Array(3000 * 2);

		for (let bandFrame = 0; bandFrame < 3000; bandFrame += 1) {
			if (bandFrame < 1485) levels[bandFrame * 2] = 250;
			if (bandFrame >= 1495) levels[bandFrame * 2 + 1] = 250;
		}
		host.source = {
			...host.source,
			bands: {
				bandCount: 2,
				framesPerSecond: 10,
				levels,
				medians: [120, 120],
				minDecibels: -48,
			},
		};
	});
}

async function tintWaveform(waveform: Locator, rmsSeconds = 0): Promise<void> {
	await bandWaveform(waveform, rmsSeconds);
	await waveform.evaluate(
		(host: HTMLElementTagNameMap['pzm-waveform'], [bass, highs]) => {
			host.style.setProperty('--pzm-waveform-tint-palette', `${bass}, ${highs}`);
			host.style.setProperty('--pzm-waveform-tint-hue', 'spectral');
		},
		[bassStop, highsStop] as const,
	);
}

function columnPixels(
	canvas: Locator,
	column: number,
	rows: [number, number],
): Promise<Array<Array<number>>> {
	return canvas.evaluate(
		(element, [x, [fromShare, toShare]]) => {
			if (!(element instanceof HTMLCanvasElement)) return [];

			const from = Math.round(element.height * fromShare);
			const to = Math.round(element.height * toShare);
			const data = element.getContext('2d')?.getImageData(x, from, 1, to - from).data;

			return Array.from({ length: to - from }, (_row, index) => [
				...(data?.subarray(index * 4, index * 4 + 3) ?? []),
			]);
		},
		[column, rows] as const,
	);
}

function expectBetween(pixel: Array<number>, [first, second]: [Pixel, Pixel]): void {
	for (const channel of [0, 1, 2]) {
		const [low = 0, high = 255] = [first, second]
			.map((colour) => colour[channel] ?? 0)
			.toSorted((one, other) => one - other);

		expect(pixel[channel]).toBeGreaterThanOrEqual(low - 2);
		expect(pixel[channel]).toBeLessThanOrEqual(high + 2);
	}
}

const bodyRow = 0.5;
const peaksRow = 0.15;

// The fixture draws 70 px a second around its value, 150 seconds unless moved
function columnAt(canvas: Locator, seconds: number, value = 150): Promise<number> {
	return canvas.evaluate(
		(element, [at, center]) =>
			element instanceof HTMLCanvasElement
				? Math.round(element.width / 2 + (at - center) * 70 * (element.width / element.clientWidth))
				: 0,
		[seconds, value] as const,
	);
}

function layered(
	canvas: Locator,
	layers: Array<[colour: string, opacity: number]>,
): Promise<Pixel> {
	return canvas.evaluate((element, fills) => {
		const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
		if (!context) throw new Error('No 2d context');

		for (const [colour, opacity] of fills) {
			const styles = getComputedStyle(element);

			context.globalAlpha = opacity;
			context.fillStyle = colour.startsWith('--') ? styles.getPropertyValue(colour) : colour;
			context.fillRect(0, 0, 1, 1);
		}

		const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;

		return [red, green, blue, alpha] satisfies [number, number, number, number];
	}, layers);
}

test(
	'the wave paints the lit colour, and a tint paints each band where it leads, repaints on its medians and steps, and shades a tinted top by its row',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { canvas, waveform } = await openWaveform(page);

		await test.step("the wave's center paints the lit colour", async () => {
			const lit = await canvas.evaluate((element) =>
				getComputedStyle(element).getPropertyValue('--_pzm-lit'),
			);

			expectPixel(await pixelAt(canvas, await middleOf(canvas)), await paintedColour(canvas, lit));
		});

		await test.step('spectral balance paints the bass end where the bass leads and the highs end where the highs lead, opaque', async () => {
			await tintWaveform(waveform);

			const columns = await Promise.all([148.2, 150].map((seconds) => columnAt(canvas, seconds)));

			await expect(async () => {
				const [bass, highs] = await canvasPixels(canvas, columns);

				expectPixel(bass, await layered(canvas, [[bassStop, 1]]));
				expectPixel(highs, await layered(canvas, [[highsStop, 1]]));
			}).toPass();
		});

		await test.step('a tint with no medians draws untinted, and draws once they arrive', async () => {
			await tintWaveform(waveform);
			await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
				const { source } = host;
				if (!source?.bands) throw new Error('No bands');

				host.source = { ...source, bands: { ...source.bands, medians: [] } };
			});

			const column = await columnAt(canvas, 148.2);

			await expect(async () => {
				expectPixel(
					await pixelAt(canvas, column),
					await layered(canvas, [['--_pzm-waveform-base', 1]]),
				);
			}).toPass();
			await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
				const { source } = host;
				if (!source?.bands) throw new Error('No bands');

				host.source = { ...source, bands: { ...source.bands, medians: [120, 120] } };
			});
			await expect(async () => {
				expectPixel(await pixelAt(canvas, column), await layered(canvas, [[bassStop, 1]]));
			}).toPass();
		});

		await test.step('with no edge shade the wave is one colour from top to center, and a shade darkens a tinted top by its row', async () => {
			await tintWaveform(waveform);

			const column = await columnAt(canvas, 148.2);
			const bass = await layered(canvas, [[bassStop, 1]]);

			await expect(async () => {
				const [top] = await canvasPixels(canvas, [column], 0.1);

				expectPixel(top, bass);
			}).toPass();

			await waveform.evaluate((host) => {
				host.style.setProperty('--pzm-waveform-edge-shade', '0.5');
			});

			const depth = await canvas.evaluate((element) => {
				if (!(element instanceof HTMLCanvasElement)) return 0;

				return Math.abs(1 - (2 * (Math.floor(element.height * 0.1) + 0.5)) / element.height);
			});

			await expect(async () => {
				const [top] = await canvasPixels(canvas, [column], 0.1);

				expectPixel(
					top,
					await layered(canvas, [
						[bassStop, 1],
						['--_pzm-waveform-shade', 0.5 * depth],
					]),
				);
				expectPixel(await pixelAt(canvas, column), bass);
			}).toPass();
		});

		await test.step('steps repaint with no repaint(): balanced silence moves from the middle of the palette to its end', async () => {
			await tintWaveform(waveform);

			const column = await columnAt(canvas, 149);
			const highs = await layered(canvas, [[highsStop, 1]]);

			await expect(async () => {
				const middle = await pixelAt(canvas, column);

				expect(middle?.[3]).toBe(255);
				expect(middle).not.toEqual(highs);
			}).toPass();
			await waveform.evaluate((host) => {
				host.style.setProperty('--pzm-waveform-tint-steps', '2');
			});
			await expect(async () => {
				expectPixel(await pixelAt(canvas, column), highs);
			}).toPass();
		});
	},
);

test('a theme on the root sets the tint, the surface it shades toward and a marker kind, and each change repaints alone', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);

	await page.addStyleTag({
		content: `
			:root[data-test-theme] #waveform-box {
				--pzm-waveform-tint-hue: spectral;
				--pzm-waveform-tint-palette: ${bassStop}, ${highsStop};
				--pzm-unlit: oklch(0.3 0 0);
			}
			:root:not([data-test-theme='dark']) #waveform-box {
				--pzm-unlit: oklch(0.97 0 0);
			}
			:root:is([data-test-theme='swapped'], [data-test-theme='cue']) #waveform-box {
				--pzm-waveform-tint-palette: ${highsStop}, ${bassStop};
			}
			:root[data-test-theme='cue'] #waveform-box {
				--pzm-marker-cue: rgb(255 0 0);
			}
		`,
	});
	await bandWaveform(waveform, 300);
	await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
		host.style.setProperty('--pzm-waveform-base', 'rgb(128 128 128)');
		host.style.setProperty('--pzm-waveform-peaks', 'rgb(128 128 128)');
		host.markers = [{ kind: 'cue', start: 151 }];
	});

	const [column, cue] = await Promise.all([columnAt(canvas, 148.2), columnAt(canvas, 151)]);
	const zones = (): Promise<Array<Pixel>> =>
		Promise.all(
			[bodyRow, peaksRow].map(async (row) => {
				const [pixel] = await canvasPixels(canvas, [column], row);

				return pixel ?? [0, 0, 0, 0];
			}),
		);

	await setRootTheme(page, 'dark');
	await expect(async () => {
		const [body, around] = await zones();

		expectPixel(body, await layered(canvas, [[bassStop, 1]]));
		expectPixel(around, await layered(canvas, [[towardSurface(bassStop, [0.6, 0.3]), 1]]));
	}).toPass();

	const red = await paintedColour(canvas, 'rgb(255 0 0)');

	expect(await pixelAt(canvas, cue)).not.toEqual(red);

	await setRootTheme(page, 'light');
	await expect(async () => {
		const [, around] = await zones();

		expectPixel(around, await layered(canvas, [[towardSurface(bassStop, [0.6, 0.97]), 1]]));
	}).toPass();

	await setRootTheme(page, 'swapped');
	await expect(async () => {
		const [body, around] = await zones();

		expectPixel(body, await layered(canvas, [[highsStop, 1]]));
		expectPixel(around, await layered(canvas, [[towardSurface(highsStop, [0.6, 0.97]), 1]]));
	}).toPass();

	await setRootTheme(page, 'cue');
	await expect(async () => {
		expectPixel(await pixelAt(canvas, cue), red);
	}).toPass();
});

test('a next wave tints from its own bands in the adjacent palette, faded by the adjacent opacity, and is two-tone without it', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);

	await fillWaveform(waveform);
	await waveform.evaluate(
		(host: HTMLElementTagNameMap['pzm-waveform'], [bass, highs]) => {
			const levels = new Uint8Array(600 * 2);

			for (let bandFrame = 0; bandFrame < 600; bandFrame += 1) levels[bandFrame * 2] = 250;
			host.style.setProperty('--pzm-waveform-tint-hue', 'spectral');
			host.style.setProperty('--pzm-waveform-adjacent-base', 'rgb(128 128 128)');
			host.style.setProperty('--pzm-waveform-adjacent-tint-palette', `${bass}, ${highs}`);
			host.nextWave = {
				durationSeconds: 60,
				source: {
					bands: {
						bandCount: 2,
						framesPerSecond: 10,
						levels,
						medians: [120, 120],
						minDecibels: -48,
					},
					peaks: {
						pairsPerSecond: 10,
						samples: Int8Array.from({ length: 1200 }, (_sample, index) => (index % 2 ? 127 : -128)),
					},
					pending: () => [],
					request: () => [],
				},
			};
			host.value = 299;
		},
		[bassStop, highsStop] as const,
	);

	const column = await columnAt(canvas, 300.5, 299);
	const drawn = async (): Promise<Pixel | undefined> => {
		const [pixel] = await canvasPixels(canvas, [column], 0.3);

		return pixel;
	};

	await expect(async () => {
		expectPixel(await drawn(), await layered(canvas, [[bassStop, 1]]));
	}).toPass();

	await waveform.evaluate((host) => {
		host.style.setProperty('--pzm-waveform-adjacent-opacity', '0.5');
	});
	await expect(async () => {
		expectPixel(await drawn(), await layered(canvas, [[bassStop, 0.5]]));
	}).toPass();

	await waveform.evaluate((host) => {
		host.style.removeProperty('--pzm-waveform-adjacent-tint-palette');
	});
	await expect(async () => {
		expectPixel(await drawn(), await layered(canvas, [['rgb(128 128 128)', 0.5]]));
	}).toPass();
});

test('a theme on the root that grows the palette to seven stops repaints alone, and the last stop paints where the highs lead', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);
	const lastStop = 'oklch(0.62 0.08 160)';
	const between = Array.from({ length: 5 }, () => 'oklch(0.6 0.08 90)').join(', ');

	await page.addStyleTag({
		content: `
			:root[data-test-theme] #waveform-box {
				--pzm-waveform-tint-hue: spectral;
				--pzm-waveform-tint-palette: ${bassStop}, ${highsStop};
			}
			:root[data-test-theme='wide'] #waveform-box {
				--pzm-waveform-tint-palette: ${bassStop}, ${between}, ${lastStop};
			}
		`,
	});
	await bandWaveform(waveform);

	const column = await columnAt(canvas, 150);

	await setRootTheme(page, 'narrow');
	await expect(async () => {
		expectPixel(await pixelAt(canvas, column), await layered(canvas, [[highsStop, 1]]));
	}).toPass();

	await setRootTheme(page, 'wide');
	await expect(async () => {
		expectPixel(await pixelAt(canvas, column), await layered(canvas, [[lastStop, 1]]));
	}).toPass();
});

test('a theme flip that changes every tint input reads the styles once and adds no element', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);

	await page.addStyleTag({
		content: `
			:root[data-test-theme] #waveform-box {
				--pzm-waveform-tint-hue: spectral;
				--pzm-waveform-tint-palette: ${bassStop}, ${highsStop};
				--pzm-unlit: oklch(0.3 0 0);
			}
		`,
	});
	await bandWaveform(waveform, 300);
	await waveform.evaluate(async (host: HTMLElementTagNameMap['pzm-waveform']) => {
		host.markers = [
			{ kind: 'cue', start: 148 },
			{ kind: 'drop', start: 151 },
		];
		await new Promise((resolve) => {
			requestAnimationFrame(() => requestAnimationFrame(resolve));
		});
	});

	const column = await columnAt(canvas, 148.2);
	const untinted = await pixelAt(canvas, column);

	const counts = await waveform.evaluate(async (host) => {
		const read = getComputedStyle;
		const counted = { added: 0, reads: 0 };
		const observer = new MutationObserver((records) => {
			for (const record of records) counted.added += record.addedNodes.length;
		});

		Object.defineProperty(globalThis, 'getComputedStyle', {
			configurable: true,
			value: (element: Element, pseudo?: null | string) => {
				if (host.contains(element)) counted.reads += 1;

				return read(element, pseudo);
			},
		});
		observer.observe(host, { childList: true, subtree: true });
		document.documentElement.dataset.testTheme = 'dark';
		for (let frame = 0; frame < 4; frame += 1) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
		observer.disconnect();
		Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: read });

		return counted;
	});

	expect(await pixelAt(canvas, column)).not.toEqual(untinted);
	expect(counts).toEqual({ added: 0, reads: 1 });
});

test('a smoothing pair takes its wide time at zoom-min and its close time at zoom-max', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);
	const columns = await Promise.all([148.5, 149, 149.5, 150].map((at) => columnAt(canvas, at)));
	const rowWith = async (smoothing: string): Promise<string> => {
		await waveform.evaluate(async (host, value) => {
			host.style.setProperty('--pzm-waveform-tint-smoothing', value);
			for (let frame = 0; frame < 3; frame += 1) {
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
		}, smoothing);

		return String(await canvasPixels(canvas, columns, bodyRow));
	};

	await tintWaveform(waveform);

	const sharp = await rowWith('0s');
	const wide = await rowWith('1s');

	expect(wide).not.toBe(sharp);

	await waveform.evaluate((host) => {
		host.setAttribute('zoom-max', '70');
	});
	expect(await rowWith('1s 0ms')).toBe(sharp);

	await waveform.evaluate((host) => {
		host.setAttribute('zoom-min', '70');
		host.setAttribute('zoom-max', '280');
	});
	expect(await rowWith('1000ms 0s')).toBe(wide);
});

test('hardness narrows the blend between band frames to a band at each edge, and at 1 leaves none', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);
	const from = await columnAt(canvas, 149.3);
	const to = await columnAt(canvas, 149.7);
	const columns = Array.from({ length: to - from }, (_column, index) => from + index);
	const blendedWith = async (hardness: string): Promise<number> => {
		await waveform.evaluate(async (host, value) => {
			host.style.setProperty('--pzm-waveform-tint-hardness', value);
			for (let frame = 0; frame < 3; frame += 1) {
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
		}, hardness);

		const read = await canvasPixels(canvas, columns, bodyRow);
		const pixels = read.map(String);
		const [first, last] = [pixels[0], pixels.at(-1)];

		return pixels.filter((pixel) => pixel !== first && pixel !== last).length;
	};

	await tintWaveform(waveform);
	await waveform.evaluate((host) => {
		host.style.setProperty('--pzm-waveform-tint-smoothing', '0s');
	});

	const soft = await blendedWith('0');
	const firm = await blendedWith('0.8');

	expect(soft).toBeGreaterThan(firm);
	expect(firm).toBeGreaterThan(0);
	expect(await blendedWith('1')).toBe(0);
});

const keptId = 'waveform';
const freshId = 'waveform-zoomable';
const twinTint =
	'--pzm-waveform-tint-palette: oklch(0.66 0.2 28), oklch(0.8 0.17 85), oklch(0.74 0.13 210); --pzm-waveform-tint-dynamics: energy';

// Same size and style, so their frames differ only in whether the paths were kept
async function openTwins(page: Page, style: string): Promise<void> {
	await page.goto('/fixtures/');
	await page.evaluate(
		([ids, hostStyle]) => {
			const holder = document.createElement('div');

			holder.style.cssText =
				'position: fixed; inset: 0 auto auto 0; z-index: 9; display: grid; gap: 8px; --pzm-waveform-length: 600px; --pzm-waveform-size: 96px';
			document.body.append(holder);
			for (const id of ids) {
				const host = document.querySelector<HTMLElementTagNameMap['pzm-waveform']>(`#${id}`);
				if (!host) throw new Error('No twin');

				host.className = '';
				host.setAttribute('style', hostStyle);
				host.markers = [];
				host.zoom = 70;
				holder.append(host);
			}
		},
		[[keptId, freshId], style] as const,
	);
}

// A new source with the same seeded data, written in the task that moves the host, so its next frame builds afresh
async function writeTwins(
	page: Page,
	{ ids, silentFrom = -10, value }: { ids: Array<string>; silentFrom?: number; value: number },
): Promise<void> {
	await page.evaluate(
		async ([hostIds, at, silent]) => {
			const sourceFor = (
				seed: number,
			): NonNullable<HTMLElementTagNameMap['pzm-waveform']['source']> => {
				let state = seed;
				const random = (): number => {
					state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;

					return state / 2_147_483_648;
				};
				const pairs = 30_000;
				const samples = new Int8Array(pairs * 2);
				const rms = new Int8Array(pairs);

				for (let pair = 0; pair < pairs; pair += 1) {
					const drawn = random();
					const low = random();
					const level = pair >= silent * 100 && pair < (silent + 2) * 100 ? 0 : drawn;

					samples[pair * 2] = -Math.round(level * 120 * low);
					samples[pair * 2 + 1] = Math.round(level * 127);
					rms[pair] = Math.round(level * 60);
				}

				return {
					peaks: { pairsPerSecond: 100, rms, rmsRange: [8, 50], samples },
					pending: () => [],
					request: () => [],
				};
			};

			for (const id of hostIds) {
				const host = document.querySelector<HTMLElementTagNameMap['pzm-waveform']>(`#${id}`);
				if (!host) throw new Error('No twin');

				host.source = { ...host.source, ...sourceFor(7) };
				if (host.nextWave) host.nextWave = { durationSeconds: 60, source: sourceFor(11) };
				host.value = at;
			}
			for (let frame = 0; frame < 4; frame += 1) {
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
		},
		[ids, value, silentFrom] as const,
	);
}

function moveKept(page: Page, value: number): Promise<number> {
	return page.evaluate(
		async ([id, at]) => {
			const host = document.querySelector<HTMLElementTagNameMap['pzm-waveform']>(`#${id}`);
			if (!host) throw new Error('No twin');

			const original = Path2D;
			let traced = 0;

			const counting = class extends original {
				override lineTo(x: number, y: number): void {
					traced += 1;
					super.lineTo(x, y);
				}

				override quadraticCurveTo(...curve: [number, number, number, number]): void {
					traced += 1;
					super.quadraticCurveTo(...curve);
				}
			};

			Reflect.set(globalThis, 'Path2D', counting);
			host.value = at;
			for (let frame = 0; frame < 4; frame += 1) {
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
			Reflect.set(globalThis, 'Path2D', original);

			return traced;
		},
		[keptId, value] as const,
	);
}

function twinDifference(page: Page): Promise<{ channels: number; largest: number; total: number }> {
	return page.evaluate(
		(ids) => {
			const imageOf = (id: string): Uint8ClampedArray => {
				const canvas = document.querySelector(`#${id} canvas`);
				if (!(canvas instanceof HTMLCanvasElement)) throw new TypeError('No canvas');

				const copy = document.createElement('canvas');

				copy.width = canvas.width;
				copy.height = canvas.height;

				const context = copy.getContext('2d', { willReadFrequently: true });
				if (!context) throw new Error('No 2d context');

				context.drawImage(canvas, 0, 0);

				return context.getImageData(0, 0, copy.width, copy.height).data;
			};
			const [kept, fresh] = ids.map((id) => imageOf(id));
			if (!kept || kept.length !== fresh?.length) throw new Error('The twins differ in size');

			let channels = 0;
			let largest = 0;

			for (const [index, channel] of kept.entries()) {
				const delta = Math.abs(channel - (fresh[index] ?? 0));

				if (delta > 0) channels += 1;
				largest = Math.max(largest, delta);
			}

			return { channels, largest, total: kept.length };
		},
		[keptId, freshId],
	);
}

// Engines may redraw an anti-aliased edge pixel when a path moves by a rounding error; a stale frame differs across whole stretches
async function expectTwinsMatch(page: Page, label = ''): Promise<void> {
	const { channels, total } = await twinDifference(page);

	expect.soft(channels / total, label).toBeLessThan(0.002);
}

test('an outline kept across frames, curved or straight, paints the frame a fresh build does', async ({
	page,
}) => {
	for (const curve of ['0', '1']) {
		await openTwins(page, `${twinTint}; --pzm-waveform-outline-curve: ${curve}`);
		await writeTwins(page, { ids: [keptId, freshId], value: 150 });

		expect.soft(await moveKept(page, 152.37), `curve ${curve}`).toBe(0);
		await writeTwins(page, { ids: [freshId], value: 152.37 });
		await expectTwinsMatch(page, `curve ${curve}`);
	}
});

test('kept outline paths follow an in-place write to the peaks, a zoom and an adjacent wave', async ({
	page,
}) => {
	await openTwins(page, twinTint);
	await writeTwins(page, { ids: [keptId, freshId], value: 150 });

	await test.step('an in-place write followed by repaint()', async () => {
		await page.evaluate(async (id) => {
			const host = document.querySelector<HTMLElementTagNameMap['pzm-waveform']>(`#${id}`);
			if (!host) throw new Error('No twin');

			host.source?.peaks?.samples.fill(0, 149 * 200, 151 * 200);
			host.source?.peaks?.rms?.fill(0, 149 * 100, 151 * 100);
			host.repaint();
			for (let frame = 0; frame < 4; frame += 1) {
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
		}, keptId);
		await writeTwins(page, { ids: [freshId], silentFrom: 149, value: 150 });
		await expectTwinsMatch(page);
	});

	await test.step('a zoom', async () => {
		await page.evaluate(
			(ids) => {
				for (const id of ids) {
					const host = document.querySelector<HTMLElementTagNameMap['pzm-waveform']>(`#${id}`);

					if (host) host.zoom = 95;
				}
			},
			[keptId, freshId],
		);
		await writeTwins(page, { ids: [freshId], silentFrom: 149, value: 150 });
		await expectTwinsMatch(page);
	});

	await test.step('an adjacent wave coming into view', async () => {
		await page.evaluate(
			(ids) => {
				for (const id of ids) {
					const host = document.querySelector<HTMLElementTagNameMap['pzm-waveform']>(`#${id}`);
					if (!host) throw new Error('No twin');

					host.zoom = 70;
					host.nextWave = { durationSeconds: 60 };
				}
			},
			[keptId, freshId],
		);
		await writeTwins(page, { ids: [keptId, freshId], value: 297.2 });

		expect.soft(await moveKept(page, 298.6)).toBe(0);
		await writeTwins(page, { ids: [freshId], value: 298.6 });
		await expectTwinsMatch(page);
	});
});

test('ticks paint from the bottom edge, a major one where a minor would fall, and none once turned off', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);
	const [minor, major] = [
		await paintedColour(canvas, 'rgb(0 200 0)'),
		await paintedColour(canvas, 'rgb(200 0 0)'),
	];
	const columns = [
		await tickColumn(canvas, { playhead: 150, seconds: 149 }),
		await tickColumn(canvas, { playhead: 150, seconds: 150 }),
	];

	await waveform.evaluate((host) => {
		host.style.setProperty('--pzm-waveform-tick-minor', 'rgb(0 200 0)');
		host.style.setProperty('--pzm-waveform-tick-major', 'rgb(200 0 0)');
		host.style.setProperty('--pzm-waveform-ticks', 'bottom');
	});
	await expect(async () => {
		const [atMinor, atMajor] = await canvasPixels(canvas, columns, 0.99);

		expectPixel(atMinor, minor);
		expectPixel(atMajor, major);
	}).toPass();
	expect(await alphasAt(canvas, columns, 0.01)).toEqual([0, 0]);

	await waveform.evaluate((host) => {
		host.style.setProperty('--pzm-waveform-ticks', 'none');
	});
	await expect(async () => {
		expect(await alphasAt(canvas, columns, 0.99)).toEqual([0, 0]);
	}).toPass();
});

test('a curved outline passes between the buckets, so a lone peak among lower ones draws lower', async ({
	page,
}) => {
	const { canvas, waveform } = await openWaveform(page);
	const column = await columnAt(canvas, 150);
	const reachWith = async (curve: string): Promise<number> =>
		waveform.evaluate(
			async (host, [value, x]) => {
				host.style.setProperty('--pzm-waveform-outline-curve', value);
				for (let frame = 0; frame < 3; frame += 1) {
					await new Promise((resolve) => requestAnimationFrame(resolve));
				}

				const element = host.querySelector('canvas');
				const data = element?.getContext('2d')?.getImageData(x, 0, 1, element.height).data;
				const center = (element?.height ?? 0) / 2;
				const top = Array.from(
					{ length: center },
					(_row, row) => data?.[row * 4 + 3] ?? 0,
				).findIndex((alpha) => alpha > 127);

				return (center - top) / (0.94 * center);
			},
			[curve, column] as const,
		);

	// Pairs alternate full and a fifth of full scale, and 150 seconds falls on a full one
	await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
		if (!host.source) throw new Error('No source');

		host.source = {
			...host.source,
			peaks: {
				pairsPerSecond: 10,
				samples: Float32Array.from({ length: 6000 }, (_sample, index) => {
					const level = Math.floor(index / 2) % 2 ? 0.2 : 1;

					return index % 2 ? level : -level;
				}),
			},
		};
	});

	expect(await reachWith('0')).toBeCloseTo(1, 1);
	expect(await reachWith('1')).toBeCloseTo(0.25 * 0.6 + 0.5 + 0.25 * 0.6, 1);
});

test(
	'with RMS the body paints the base colour and the zone out to the peaks the peaks colour, moved part of the way to the surface, with no rim where they meet',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { canvas, waveform } = await openWaveform(page);

		await test.step('where the body reaches the peaks, or there is no RMS, the wave edge is the base colour with no rim', async () => {
			// The wave's top edge falls a quarter of the way into a pixel row, leaving that pixel three quarters covered
			const edgeRow = 0.2;

			await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform'], rowFraction) => {
				const canvasElement = host.querySelector('canvas');
				if (!canvasElement || !host.source) throw new Error('No canvas or source');

				const center = canvasElement.height / 2;
				const edge = Math.floor(canvasElement.height * rowFraction) + 0.25;
				const amplitude = (center - edge) / (0.94 * center);

				host.style.setProperty('--pzm-waveform-edge-shade', 'initial');
				host.source = {
					...host.source,
					peaks: {
						pairsPerSecond: 10,
						rms: new Float32Array(1490).fill(amplitude),
						samples: Float32Array.from({ length: 6000 }, (_sample, index) =>
							index % 2 ? amplitude : -amplitude,
						),
					},
				};
			}, edgeRow);

			const columns = [await columnAt(canvas, 148.2), await columnAt(canvas, 150)];

			await expect(async () => {
				const base = await layered(canvas, [['--_pzm-waveform-base', 1]]);

				const edges = await canvasPixels(canvas, columns, edgeRow);

				for (const pixel of edges) {
					expect(pixel[3]).toBeGreaterThan(0);
					expect(pixel[3]).toBeLessThan(255);
					for (const channel of [0, 1, 2]) {
						expect(Math.abs((pixel[channel] ?? 0) - (base[channel] ?? 0))).toBeLessThanOrEqual(3);
					}
				}
			}).toPass();
		});

		await test.step('with RMS the body paints the base colour and the zone out to the peaks the peaks colour, until the RMS ends', async () => {
			await fillWaveform(waveform, 149);

			const withRms = await columnAt(canvas, 148.2);
			const pastRms = await columnAt(canvas, 150);

			await expect(async () => {
				const [base, peaks] = await Promise.all([
					layered(canvas, [['--_pzm-waveform-base', 1]]),
					layered(canvas, [['--_pzm-waveform-peaks', 1]]),
				]);
				const [body] = await canvasPixels(canvas, [withRms], bodyRow);
				const [around, bare] = await canvasPixels(canvas, [withRms, pastRms], peaksRow);

				expect(peaks).not.toEqual(base);
				expectPixel(body, base);
				expectPixel(around, peaks);
				expectPixel(bare, base);
			}).toPass();
		});

		await test.step('the peaks zone moves part of the way to the surface, dark or light, and its depth repaints with no repaint()', async () => {
			await tintWaveform(waveform, 300);

			const column = await columnAt(canvas, 148.2);
			const zones = (): Promise<Array<Pixel>> =>
				Promise.all(
					[bodyRow, peaksRow].map(async (row) => {
						const [pixel] = await canvasPixels(canvas, [column], row);

						return pixel ?? [0, 0, 0, 0];
					}),
				);
			const bass = await layered(canvas, [[bassStop, 1]]);

			await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
				host.style.setProperty('--pzm-unlit', 'oklch(0.3 0 0)');
				host.repaint();
			});
			await expect(async () => {
				const [body, around] = await zones();

				expectPixel(body, bass);
				expectPixel(around, await layered(canvas, [[towardSurface(bassStop, [0.6, 0.3]), 1]]));
			}).toPass();
			await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
				host.style.setProperty('--pzm-unlit', 'oklch(0.97 0 0)');
				host.repaint();
			});
			await expect(async () => {
				const [, around] = await zones();

				expectPixel(around, await layered(canvas, [[towardSurface(bassStop, [0.6, 0.97]), 1]]));
			}).toPass();

			await test.step('across the clipped body edge every pixel is a blend of the two zones, with no seam of a third colour', async () => {
				const [body = [0, 0, 0, 0], around = [0, 0, 0, 0]] = await zones();
				const rows = await columnPixels(canvas, column, [0.15, 0.5]);

				expect(rows.length).toBeGreaterThan(4);
				for (const pixel of rows) expectBetween(pixel, [body, around]);
			});
			await waveform.evaluate((host) => {
				host.style.setProperty('--pzm-waveform-peaks-depth', 'calc(0.5 / 2)');
			});
			await expect(async () => {
				const [body, around] = await zones();

				expectPixel(body, bass);
				expectPixel(around, await layered(canvas, [[towardSurface(bassStop, [0.25, 0.97]), 1]]));
			}).toPass();
		});
	},
);

test(
	"dimmed and disabled each draw untinted and flat, hold a consumer's tokens, and a token written for the state wins there",
	{ tag: '@mobile' },
	async ({ page }) => {
		const { canvas, waveform } = await openWaveform(page);

		for (const [state, selector] of [
			['dimmed', '[dimmed]'],
			['disabled', ':disabled'],
		] as const) {
			await test.step(`${state} draws untinted and flat, holds a consumer's tokens, and a token written for ${state} wins there`, async () => {
				await tintWaveform(waveform, 300);

				const column = await columnAt(canvas, 148.2);
				const zones = async (): Promise<Array<Pixel | undefined>> => [
					...(await canvasPixels(canvas, [column], bodyRow)),
					...(await canvasPixels(canvas, [column], peaksRow)),
				];

				await waveform.evaluate((host, attribute) => {
					host.setAttribute(attribute, '');
				}, state);
				const untinted = await columnAt(canvas, 149);

				await expect(async () => {
					const [body, around] = await zones();
					const [flat] = await canvasPixels(canvas, [untinted], bodyRow);

					expect(flat?.[3]).toBe(255);
					expectPixel(body, flat ?? [0, 0, 0, 0]);
					expectPixel(around, flat ?? [0, 0, 0, 0]);
				}).toPass();

				const tokens = await page.addStyleTag({
					content: [
						'#waveform { --pzm-waveform-base: rgb(255 255 0); --pzm-waveform-peaks: rgb(0 0 255) }',
						`#waveform${selector} { --pzm-waveform-peaks: rgb(0 128 0) }`,
					].join('\n'),
				});

				await expect(async () => {
					const [body, around] = await zones();

					expectPixel(body, await layered(canvas, [['rgb(255 255 0)', 1]]));
					expectPixel(around, await layered(canvas, [['rgb(0 128 0)', 1]]));
				}).toPass();
				await tokens.evaluate((sheet) => {
					if (sheet instanceof Element) sheet.remove();
				});
				await waveform.evaluate((host, attribute) => {
					host.removeAttribute(attribute);
				}, state);
			});
		}
	},
);

test('a drag right walks back and seeks once', async ({ isMobile, page }) => {
	test.skip(isMobile, mouseOnly);

	const { canvas, waveform } = await openWaveform(page);

	await waveform.evaluate((element) => {
		element.addEventListener('change', () => {
			element.dataset.changes = String(Number(element.dataset.changes ?? 0) + 1);
		});
	});

	await drag(page, canvas, { x: 140, y: 0 });

	const { changes, value } = await waveform.evaluate((element) => ({
		changes: element.dataset.changes,
		value: Number(Reflect.get(element, 'value')),
	}));

	expect(value).toBeCloseTo(148, 5);
	expect(changes).toBe('1');
});

// A page from 146.2 seconds is almost four long, so a few hundred ms of play stays on it
test('an inert waveform takes no focus or drag and still scrolls while playing', async ({
	isMobile,
	page,
}) => {
	test.skip(isMobile, mouseOnly);

	const { canvas, waveform } = await openWaveform(page);
	const control = waveform.locator('.pzm-waveform');

	await waveform.evaluate((element) => {
		const startMs = performance.now();

		Object.assign(element, {
			inert: true,
			playing: true,
			readTime: () => 147 + (performance.now() - startMs) / 1000,
		});
	});
	await control.evaluate((element) => {
		if (element instanceof HTMLElement) element.focus();
	});
	await expect(control).not.toBeFocused();

	await drag(page, canvas, { x: 140, y: 0 });
	expect(await waveform.evaluate((element) => Number(Reflect.get(element, 'value')))).toBe(150);

	const before = await upperRow(canvas);

	await expect.poll(() => upperRow(canvas)).not.toBe(before);
});

test(
	'under reduced motion the picture holds still while the playhead crosses it',
	{ tag: '@mobile' },
	async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });

		const { canvas, waveform } = await openWaveform(page);

		await waveform.evaluate((element) => {
			const startMs = performance.now();

			Object.assign(element, {
				playing: true,
				readTime: () => 147 + (performance.now() - startMs) / 1000,
				value: 147,
			});
		});

		let before = await upperRow(canvas);

		await expect
			.poll(async () => {
				const previous = before;

				before = await upperRow(canvas);

				return before === previous;
			})
			.toBe(true);

		const playheadBefore = await readPlayhead(waveform);

		await expect.poll(() => readPlayhead(waveform)).not.toBe(playheadBefore);
		expect(await upperRow(canvas)).toBe(before);
	},
);

test(
	'clientXOf lands on the playhead, in a paged window too',
	{ tag: '@mobile' },
	async ({ page }) => {
		const { waveform } = await openWaveform(page);
		const gap = (): Promise<number> =>
			waveform.evaluate((element) => {
				const playhead = element.querySelector('.pzm-waveform-playhead');
				if (!playhead || !('clientXOf' in element) || !('value' in element)) return NaN;

				const box = playhead.getBoundingClientRect();
				const { clientXOf } = element as { clientXOf: (value: unknown) => number };

				return Math.abs(clientXOf.call(element, element.value) - (box.left + box.width / 2));
			});

		await waveform.evaluate((element) => Object.assign(element, { value: 147 }));
		await expect.poll(gap).toBeLessThan(0.5);

		await page.emulateMedia({ reducedMotion: 'reduce' });
		await waveform.evaluate((element) => Object.assign(element, { value: 149 }));
		await expect.poll(gap).toBeLessThan(0.5);
	},
);

test('a host tabindex of -1 leaves the tab order, and a press still focuses the waveform', async ({
	isMobile,
	page,
}) => {
	test.skip(isMobile, 'A phone has no Tab key');

	const { canvas, waveform } = await openWaveform(page);
	const hasFocus = (): Promise<boolean> =>
		waveform.evaluate((host) => host.contains(document.activeElement));

	await canvas.click();
	expect(await hasFocus()).toBe(true);

	// WebKit walks back from the pressed canvas, and the stop before it is the control it sits in
	await page.keyboard.press('Tab');
	expect(await hasFocus()).toBe(false);
	await page.keyboard.press('Shift+Tab');
	expect(await hasFocus()).toBe(true);

	await waveform.evaluate((host) => {
		host.setAttribute('tabindex', '-1');
	});
	await page.keyboard.press('Tab');
	await page.keyboard.press('Shift+Tab');
	expect(await hasFocus()).toBe(false);

	await canvas.click();
	expect(await hasFocus()).toBe(true);
});

test(
	'a label takes its tokens, sits on a scrim, is drawn by renderLabel and fades for a crossed marker',
	{ tag: '@mobile' },
	async ({ page }) => {
		await page.goto('/fixtures/');

		await test.step('the playhead, ghost, label, readout and touch tokens each land on their own part, and the parked label keeps its insets from the wave', async () => {
			const waveform = page.locator('#waveform-tokens');
			const playhead = waveform.locator('.pzm-waveform-playhead');
			const label = waveform.locator('.pzm-waveform-label').first();

			await waveform.locator('canvas').scrollIntoViewIfNeeded();
			await expect.soft(playhead).toHaveCSS('inline-size', '1px');
			await expect.soft(playhead).toHaveCSS('background-color', 'rgb(255, 0, 0)');
			await expect
				.soft(waveform.locator('.pzm-waveform-ghost'))
				.toHaveCSS('background-color', 'rgb(7, 8, 9)');
			await expect.soft(label).toHaveText('Intro');
			await expect.soft(label).toHaveCSS('color', 'rgb(240, 241, 242)');
			await expect.soft(label).toHaveCSS('background-color', 'rgb(4, 5, 6)');
			await expect.soft(label).toHaveCSS('font-family', 'monospace');
			await expect.soft(label).toHaveCSS('font-size', '14px');
			await expect.soft(label).toHaveCSS('line-height', '21px');
			await expect
				.soft(waveform.locator('.pzm-waveform-readout'))
				.toHaveCSS('color', 'rgb(1, 2, 3)');
			await expect.soft(waveform.locator('.pzm-waveform')).toHaveCSS('touch-action', 'none');

			const inline = await waveform.evaluate((host) => {
				const wave = host.querySelector('canvas')?.getBoundingClientRect();
				const parked = host.querySelector('.pzm-waveform-label');
				if (!wave || !parked) throw new Error('The waveform drew no label');

				const text = document.createRange();

				text.selectNodeContents(parked);

				return text.getBoundingClientRect().left - wave.left;
			});

			expect.soft(inline).toBeCloseTo(16, 1);
			// 6rem of size: the label's 0.04 inset, untouched by the inline token
			// Firefox lays out in sixtieths of a pixel and reports 3.83333px
			const lift = await label.evaluate((parked) => getComputedStyle(parked).bottom);

			expect.soft(Number(lift.replace('px', ''))).toBeCloseTo(3.84, 1);
		});

		await test.step('a scrim spans the wave under the label, and a block inset lifts the label', async () => {
			const waveform = page.locator('#waveform-pinned');
			const scrim = waveform.locator('.pzm-waveform-scrim');
			const label = waveform.locator('.pzm-waveform-label').first();

			await waveform.locator('canvas').scrollIntoViewIfNeeded();
			await expect.soft(label).toHaveText('Intro');
			await expect.soft(scrim).toHaveCSS('background-image', /rgb\(13, 14, 15\)/);

			const boxes = await waveform.evaluate((host) =>
				[...host.querySelectorAll('canvas, .pzm-waveform-scrim')].map((part) => {
					const { height, width, x, y } = part.getBoundingClientRect();

					return [x, y, width, height];
				}),
			);

			expect.soft(boxes[1]).toEqual(boxes[0]);
			await expect.soft(label).toHaveCSS('bottom', '14px');
		});

		await test.step('a label is drawn by renderLabel from the marker and its own keys, and goes back to the text without it', async () => {
			const waveform = page.locator('#waveform-pinned');
			const label = waveform.locator('.pzm-waveform-label').first();

			await waveform.locator('canvas').scrollIntoViewIfNeeded();
			await expect.soft(label).toHaveText('Intro');
			await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
				host.markers = [{ label: 'Spoken', start: 100, title: 'Opening' }];
				host.renderLabel = (marker, element) => {
					const title = document.createElement('b');

					title.textContent = String(marker.title);
					element.append(`${String(marker.start)} `, title);
				};
			});

			await expect.soft(label).toHaveText('100 Opening');
			await expect.soft(label.locator('b')).toHaveText('Opening');
			await expect.soft(label).toHaveAttribute('aria-hidden', 'true');

			await waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform']) => {
				host.renderLabel = undefined;
			});
			await expect.soft(label).toHaveText('Spoken');
		});

		await test.step('the fade tokens set where the parked label gives way to a marker the playhead has crossed', async () => {
			const waveform = page.locator('#waveform-pinned');
			const parked = waveform.locator('.pzm-waveform-label').first();
			const mark = (fadeEnd: string): Promise<void> =>
				waveform.evaluate((host: HTMLElementTagNameMap['pzm-waveform'], end) => {
					host.style.setProperty('--pzm-waveform-label-fade-end', end);
					host.markers = [
						{ label: 'Before', start: 100 },
						{ label: 'Crossed', start: 149.5 },
					];
				}, fadeEnd);

			await waveform.locator('canvas').scrollIntoViewIfNeeded();
			await mark('1');
			await expect.soft(parked).toHaveText('Before');
			await expect
				.poll(() => parked.evaluate((label) => Number(getComputedStyle(label).opacity)))
				.toBeLessThan(1);

			await mark('0');
			await expect.soft(parked).toHaveText('Crossed');
			await expect.soft(parked).toHaveCSS('opacity', '1');
		});
	},
);
