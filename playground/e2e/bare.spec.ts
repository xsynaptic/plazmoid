import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { clear } from './colour.ts';

test.beforeEach(async ({ page }) => {
	await page.goto('/fixtures/no-skin/');
});

function readEdge(button: Locator): Promise<{ edge: string; faint: string; text: string }> {
	return button.evaluate((element) => {
		const cap = element.querySelector('.pzm-button-cap');
		if (!cap) throw new Error('The button has no cap');

		const shadows = getComputedStyle(cap).boxShadow.split(/,(?![^(]*\))/);
		const probe = document.createElement('i');

		probe.style.backgroundColor = 'color-mix(in oklab, currentcolor 35%, transparent)';
		cap.append(probe);

		const faint = getComputedStyle(probe).backgroundColor;

		probe.remove();

		return {
			edge: shadows[2]?.trim().replace(/ 0px 0px 0px [\d.]+px$/, '') ?? '',
			faint,
			text: getComputedStyle(element).color,
		};
	});
}

async function isEdged(button: Locator, strength: 'faint' | 'text'): Promise<boolean> {
	const edge = await readEdge(button);

	return edge.edge === edge[strength];
}

function readLed(page: Page, id: string): Promise<Record<string, string>> {
	return page.locator(id).evaluate((led) => {
		const probe = document.createElement('i');

		led.append(probe);

		const mixes = Object.fromEntries(
			Object.entries({
				glass: 'color-mix(in oklab, var(--_pzm-unlit) 60%, #000)',
				tint: 'color-mix(in oklab, currentcolor 30%, transparent)',
			}).map(([name, colour]) => {
				probe.style.backgroundColor = colour;

				return [name, getComputedStyle(probe).backgroundColor];
			}),
		);

		probe.remove();

		const lens = getComputedStyle(led, '::after');

		return {
			...mixes,
			bezel: getComputedStyle(led).backgroundColor,
			inset: lens.top,
			lens: lens.backgroundColor,
		};
	});
}

function readMeter(page: Page, id: string): Promise<Record<string, string>> {
	return page.locator(`${id} .pzm-meter`).evaluate((meter) => {
		const probe = document.createElement('i');

		meter.append(probe);

		const mixes = Object.fromEntries(
			Object.entries({
				bedModelled: 'color-mix(in oklab, var(--_pzm-unlit) 55%, #000)',
				bezelToken: 'var(--pzm-bezel)',
				lensModelled: 'color-mix(in oklab, var(--_pzm-unlit) 60%, #000)',
				lensToken: 'var(--pzm-lens)',
				tint: 'color-mix(in oklab, currentcolor 30%, transparent)',
				unlitModelled: 'color-mix(in oklab, var(--_pzm-lit) 12%, var(--_pzm-unlit))',
				// The 0% mix mirrors relief 0; without it the last digit differs
				unlitTinted:
					'color-mix(in oklab, var(--_pzm-lit) 12%, color-mix(in oklab, oklch(27.4% 0.005 286deg) 0%, color-mix(in oklab, currentcolor 30%, transparent)))',
			}).map(([name, colour]) => {
				probe.style.backgroundColor = colour;

				return [name, getComputedStyle(probe).backgroundColor];
			}),
		);

		probe.remove();

		const segments = meter.querySelector('.pzm-meter-segments');
		const clip = meter.querySelector('.pzm-meter-clip');
		if (!segments || !clip) throw new Error('The meter has no segments or no clip lens');

		return {
			...mixes,
			bed: getComputedStyle(meter).backgroundColor,
			lens: getComputedStyle(clip).backgroundColor,
			segments: getComputedStyle(segments).backgroundImage,
		};
	});
}

function lightness(colour: string): number {
	return Number(/^okl(?:ab|ch)\(([\d.]+)/.exec(colour)?.[1]);
}

async function readGlass(
	page: Page,
	id: string,
): Promise<{ edge: string; fill: number; inner: number; outer: number; text: number }> {
	const glass = await page.locator(id).evaluate((element) => {
		const style = getComputedStyle(element);

		return {
			edge: style.borderTopWidth,
			fill: style.backgroundColor,
			inner: element.clientHeight,
			outer: (element as HTMLElement).offsetHeight,
			text: style.color,
		};
	});

	return { ...glass, fill: lightness(glass.fill), text: lightness(glass.text) };
}

test('a bare cap with no legend draws a faint edge in the text colour, which a legend, a cap or an edge takes away', async ({
	page,
}) => {
	const blank = await readEdge(page.locator('#bare-blank .pzm-button'));
	const ledOnly = await readEdge(page.locator('#bare-led-only .pzm-button'));
	const legend = await readEdge(page.locator('#bare-legend .pzm-button'));

	expect(blank.edge).toBe(blank.faint);
	expect(ledOnly.edge).toBe(ledOnly.faint);
	expect(legend.edge).toMatch(clear);

	for (const id of ['amber', 'flat', 'edged']) {
		const { edge } = await readEdge(page.locator(`#${id}-blank .pzm-button`));

		expect(edge, id).toMatch(clear);
	}
});

test('the edge follows a legend added or removed later, and lights at full strength once latched', async ({
	page,
}) => {
	const host = page.locator('#bare-blank');
	const button = host.locator('.pzm-button');
	const rest = await readEdge(button);

	await host.evaluate((element) => {
		const legend = document.createElement('span');

		legend.textContent = 'M';
		element.append(legend);
	});
	await expect
		.poll(async () => readEdge(button))
		.toMatchObject({ edge: expect.stringMatching(clear) });
	await expect(button.locator('.pzm-button-cap > span')).toHaveText('M');

	await button.locator('.pzm-button-cap > span').evaluate((legend) => {
		legend.remove();
	});

	await expect.poll(() => isEdged(button, 'faint')).toBe(true);

	await button.click();
	await page.mouse.move(0, 0);
	await expect(button).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(() => isEdged(button, 'text')).toBe(true);

	const latched = await readEdge(button);

	expect(latched.text).not.toBe(rest.text);
});

test(
	'a bare unlit LED is a tint of the text around it with no bezel, and a skinned one keeps its glass',
	{ tag: '@mobile' },
	async ({ page }) => {
		const bare = await readLed(page, '#bare-led');
		const amber = await readLed(page, '#amber-led');

		expect(bare.lens).toBe(bare.tint);
		expect(bare.bezel).toMatch(clear);
		expect(bare.inset).toBe('2px');

		expect(amber.lens).toBe(amber.glass);
		expect(amber.bezel).not.toMatch(clear);
		expect(amber.inset).toBe('3.75px');
	},
);

test(
	'a bare meter has a clear bed and tinted unlit segments, bar or ladder, and a skinned one keeps its bezel and lens',
	{ tag: '@mobile' },
	async ({ page }) => {
		for (const id of ['#bare-meter', '#bare-ladder']) {
			const bare = await readMeter(page, id);

			expect(bare.bed, id).toMatch(clear);
			expect(bare.lens, id).toBe(bare.tint);
			expect(bare.segments, id).toContain(bare.unlitTinted);
		}

		const amber = await readMeter(page, '#amber-meter');

		expect(amber.bed).toBe(amber.bedModelled);
		expect(amber.lens).toBe(amber.lensModelled);
		expect(amber.segments).toContain(amber.unlitModelled);

		const flat = await readMeter(page, '#flat-meter');

		expect(flat.bed).toBe(flat.bezelToken);
		expect(flat.lens).toBe(flat.lensToken);
		expect(flat.segments).toContain(flat.unlitModelled);
	},
);

test(
	'bare glass has an edge and follows the colour scheme, and skinned glass does neither',
	{ tag: '@mobile' },
	async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'light' });

		const light = await readGlass(page, '#bare-screen');
		const amberLight = await readGlass(page, '#amber-screen');
		const flat = await readGlass(page, '#flat-screen');
		const own = await readGlass(page, '#own-glass');

		expect(light.edge).toBe('1px');
		expect(amberLight.edge).toBe('0px');
		expect(amberLight.inner).toBe(amberLight.outer);
		expect(flat.edge).toBe('1px');
		expect(light.outer).toBe(amberLight.outer);

		expect(light.fill).toBeGreaterThan(0.9);
		expect(light.text).toBeLessThan(0.3);
		expect(own.text).toBeGreaterThan(0.7);

		await page.emulateMedia({ colorScheme: 'dark' });

		const dark = await readGlass(page, '#bare-screen');

		// Canvas, which each engine darkens differently
		expect(dark.fill).toBeLessThan(0.3);
		expect(dark.text).toBeGreaterThan(0.7);
		expect(await readGlass(page, '#amber-screen')).toEqual(amberLight);
		expect(amberLight.fill).toBeLessThan(0.2);
		expect(amberLight.text).toBeGreaterThan(0.7);
	},
);

function readFill(page: Page, selector: string, pseudo?: string): Promise<string> {
	return page
		.locator(selector)
		.evaluate((element, part) => getComputedStyle(element, part).backgroundColor, pseudo);
}

function probeColour(page: Page, selector: string, colour: string): Promise<string> {
	return page.locator(selector).evaluate((element, expression) => {
		const probe = document.createElement('i');

		probe.style.backgroundColor = expression;
		element.append(probe);

		const computed = getComputedStyle(probe).backgroundColor;

		probe.remove();

		return computed;
	}, colour);
}

const translucent = /\/ [\d.]+\)$/;

test(
	'a bare slider groove is the text colour around it at 30%, and a skinned one keeps its grey',
	{ tag: '@mobile' },
	async ({ page }) => {
		const tint = await probeColour(
			page,
			'#bare',
			'color-mix(in oklab, currentcolor 30%, transparent)',
		);

		expect(tint).toMatch(/\/ 0\.3\)$/);
		expect(await readFill(page, '#bare-slider .pzm-slider-groove')).toBe(tint);
		expect(await readFill(page, '#amber-slider .pzm-slider-groove')).toBe(
			await probeColour(
				page,
				'#amber',
				'color-mix(in oklab, oklch(27.4% 0.005 286deg) 100%, transparent)',
			),
		);
	},
);

test(
	'what must hide what is behind it stays solid with no skin: a dark readout’s glass and a disabled puck',
	{ tag: '@mobile' },
	async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'dark' });

		const readout = await readFill(page, '#bare-xy .pzm-xy-readout');

		expect(lightness(readout)).toBeLessThan(0.3);
		expect(readout).not.toMatch(translucent);

		const live = await readFill(page, '#bare-xy .pzm-xy-puck', '::before');

		await page.locator('#bare-xy').evaluate((pad) => {
			pad.setAttribute('disabled', '');
		});
		// The fill eases, and a reading taken mid-fade is still solid
		await page
			.locator('#bare-xy .pzm-xy-puck')
			.evaluate((puck) =>
				Promise.all(puck.getAnimations({ subtree: true }).map((animation) => animation.finished)),
			);

		const dimmed = await readFill(page, '#bare-xy .pzm-xy-puck', '::before');

		expect(await readFill(page, '#bare-xy .pzm-xy-field', '::before')).toMatch(translucent);
		expect(dimmed).not.toBe(live);
		expect(dimmed).not.toMatch(translucent);
	},
);
