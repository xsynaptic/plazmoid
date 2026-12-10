import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { expectEdge, paintedLine, paintedRuns, softEdge } from './paint-probe.ts';

// One flat colour for every zone, so a lit pixel is told from a dim one whichever zone it sits in
const flatZones = 'pzm-meter { --pzm-lit: #0f0; --pzm-lit-warning: #0f0; --pzm-lit-danger: #0f0; }';

test.beforeEach(async ({ page }) => {
	await page.clock.install({ time: 0 });
	await page.goto('/fixtures/');
	await page.addStyleTag({ content: flatZones });
	await page.clock.pauseAt(60_000);
});

function isLit([red, green, blue]: [number, number, number]): boolean {
	return green > 150 && green - Math.max(red, blue) > 50;
}

// Measured from the end the bar grows from: the bottom, or the left when horizontal
async function litRuns(meter: Locator, axis: 'x' | 'y'): Promise<Array<[number, number]>> {
	const line = await paintedLine(meter.locator('.pzm-meter'), axis);
	const runs = paintedRuns(line, isLit);

	return axis === 'x'
		? runs
		: runs
				.map(([from, to]): [number, number] => [line.lengthPx - to, line.lengthPx - from])
				.toReversed();
}

async function setLevel(page: Page, meter: Locator, decibels: number): Promise<void> {
	await meter.evaluate(
		(element, amplitude) => {
			Object.assign(element, { level: amplitude });
		},
		10 ** (decibels / 20),
	);
	await page.clock.runFor(100);
}

function isUnlit(runs: Array<[number, number]>, [from, to]: [number, number]): boolean {
	return runs.every(([runFrom, runTo]) => runTo <= from || runFrom >= to);
}

// 30 segments of 4px over 60 dB, the first starting 1px in from the end
test(
	'a level lights the bar to its decibels, the bar falls away under the peak it holds, and 0 dBFS lights the clip lens until its hold is over',
	{ tag: '@mobile' },
	async ({ page }) => {
		const meter = page.locator('#meter');

		await test.step('a level lights the bar to its decibels, then the bar falls away under the peak it holds', async () => {
			await setLevel(page, meter, -30);

			const risen = await litRuns(meter, 'y');

			expectEdge(risen.at(0)?.[0], 1);
			expectEdge(risen.at(-1)?.[1], 60);
			expect(isUnlit(risen, [62, 128])).toBe(true);

			await meter.evaluate((element) => {
				Object.assign(element, { level: 0 });
			});
			await page.clock.runFor(750);

			const falling = await litRuns(meter, 'y');

			expectEdge(falling.at(-1)?.[1], 60);
			expect(isUnlit(falling, [34, 56])).toBe(true);
			expect(isUnlit(falling, [1, 28])).toBe(false);

			await page.clock.runFor(2500);
			expect(await litRuns(meter, 'y')).toEqual([]);
		});

		await test.step('reaching 0 dBFS lights the clip lens, which goes out once its hold is over', async () => {
			const lensRuns = async (): Promise<number> => {
				const line = await paintedLine(meter.locator('.pzm-meter-clip'), 'x');

				return paintedRuns(line, isLit).length;
			};

			expect(await lensRuns()).toBe(0);

			await setLevel(page, meter, 0);
			expect(await lensRuns()).toBe(1);

			await setLevel(page, meter, -30);
			await page.clock.runFor(1500);
			expect(await lensRuns()).toBe(0);
		});
	},
);

function isWarm([red, green, blue]: [number, number, number]): boolean {
	return red > 150 && red - Math.max(green, blue) > 50;
}

// -20 dB sits at 48.7% of an IEC bar from -60 to 0, and the -12 dB hot zone at 69.2%, against 66.7% and 80% linearly
test(
	'an IEC taper lights less of the bar for the same level and starts its hot zone lower to match',
	{ tag: '@mobile' },
	async ({ page }) => {
		const meter = page.locator('#meter');
		const warmRuns = async (): Promise<Array<[number, number]>> => {
			const line = await paintedLine(meter.locator('.pzm-meter'), 'y');

			return paintedRuns(line, isWarm)
				.map(([from, to]): [number, number] => [line.lengthPx - to, line.lengthPx - from])
				.toReversed();
		};

		await meter.evaluate((element) => {
			element.setAttribute('taper', 'iec');
		});
		await setLevel(page, meter, -20);

		const lit = await litRuns(meter, 'y');

		expectEdge(lit.at(-1)?.[1], 56);

		await page.addStyleTag({
			content: 'pzm-meter { --pzm-lit-warning: #f00; --pzm-lit-danger: #f00; }',
		});
		await setLevel(page, meter, -1);

		const iecWarm = await warmRuns();

		expectEdge(iecWarm.at(0)?.[0], 85);

		await meter.evaluate((element) => {
			element.removeAttribute('taper');
		});

		const linearWarm = await warmRuns();

		expectEdge(linearWarm.at(0)?.[0], 97);
	},
);

async function partBoxes(page: Page, id: string): Promise<{ meter: DOMRect; segments: DOMRect }> {
	return page.locator(`#${id}`).evaluate((element) => {
		const meter = element.querySelector('.pzm-meter')?.getBoundingClientRect();
		const segments = element.querySelector('.pzm-meter-segments')?.getBoundingClientRect();
		if (!meter || !segments) throw new Error('The meter did not render');

		return { meter: meter.toJSON() as DOMRect, segments: segments.toJSON() as DOMRect };
	});
}

test(
	'a ladder lights a segment per threshold, a value lights from its origin, and a length of 100% fills the parent',
	{ tag: '@mobile' },
	async ({ page }) => {
		// Five segments 25.2px apart; a lens highlight can split one segment's light in two
		await test.step('a ladder lights one segment for each threshold the level has reached', async () => {
			const ladder = page.locator('#ladder');

			await setLevel(page, ladder, -5);

			const runs = await litRuns(ladder, 'y');
			const lit = runs.map(([from, to]) => Math.floor((from + to) / 2 / 25.2));

			expect.soft([...new Set(lit)]).toEqual([0, 1, 2]);
		});

		// 31 segments of 4px from -1 to 1, so the origin at 0 falls inside the segment from 61px to 65px
		await test.step('a value lights from the origin toward it, either way, and nothing at the origin itself', async () => {
			const correlation = page.locator('#correlation');
			const lightTo = async (value: number): Promise<Array<[number, number]>> => {
				await correlation.evaluate((element, next) => {
					Object.assign(element, { value: next });
				}, value);

				return litRuns(correlation, 'x');
			};

			expect.soft(await litRuns(correlation, 'x')).toEqual([]);

			const above = await lightTo(0.5);

			softEdge(above.at(0)?.[0], 65);
			softEdge(above.at(-1)?.[1], 92);

			const below = await lightTo(-1);

			softEdge(below.at(0)?.[0], 1);
			softEdge(below.at(-1)?.[1], 60);
		});

		await test.step('a length of 100% fills the parent, draws the segments a fixed length does, and runs a horizontal ladder the same inset from both ends', async () => {
			const percent = await partBoxes(page, 'meter-percent');
			const fixed = await partBoxes(page, 'meter-fixed');
			const { meter, segments } = await partBoxes(page, 'ladder-percent');

			expect.soft(percent.meter.height).toBeCloseTo(150, 1);
			expect.soft(percent.segments.height).toBeCloseTo(fixed.segments.height, 1);
			expect.soft(percent.segments.bottom).toBeCloseTo(fixed.segments.bottom, 1);

			expect.soft(meter.width).toBeCloseTo(150, 1);
			expect.soft(segments.left - meter.left).toBeGreaterThan(0);
			expect.soft(meter.right - segments.right).toBeCloseTo(segments.left - meter.left, 1);
		});
	},
);
