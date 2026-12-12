import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

function setTokens(target: Locator, tokens: Record<string, string>): Promise<void> {
	return target.evaluate((element: HTMLElement, entries) => {
		for (const [name, value] of entries) element.style.setProperty(name, value);
	}, Object.entries(tokens));
}

function root(page: Page): Locator {
	return page.locator('html');
}

test.beforeEach(async ({ page }) => {
	await page.goto('/fixtures/');
});

test('the press and fade durations reach a cap and a readout, and reduced motion still stills the toggle', async ({
	page,
}) => {
	const toggleCap = page.locator('#route .pzm-toggle-cap');

	await setTokens(root(page), {
		'--pzm-fade-duration': '70ms',
		'--pzm-press-duration': '35ms',
	});

	await expect(page.locator('#kick .pzm-button-cap')).toHaveCSS(
		'transition-duration',
		'0.035s, 0.035s, 0.035s',
	);
	await expect(page.locator('#level .pzm-dial-readout')).toHaveCSS(
		'transition-duration',
		'0.07s, 0.07s, 0.07s, 0.07s',
	);
	await expect(toggleCap).toHaveCSS('transition-duration', '0.035s, 0.035s');

	await page.emulateMedia({ reducedMotion: 'reduce' });

	await expect(toggleCap).toHaveCSS('transition-duration', '0s');
});

const legends = [
	{ host: '#kick', part: '.pzm-button-cap > span', token: '--pzm-button-font-ratio' },
	{ host: '#mode', part: '.pzm-segmented-option', token: '--pzm-segmented-font-ratio' },
	{ host: '#talk', part: '.pzm-switch-position', token: '--pzm-switch-font-ratio' },
	{ host: '#route', part: '.pzm-toggle-position', token: '--pzm-toggle-font-ratio' },
];

test('the legend font size reaches the text of each press control, and a control’s own ratio overrides it', async ({
	page,
}) => {
	await page.locator('#kick').evaluate((button) => {
		const legend = document.createElement('span');

		legend.textContent = 'Kick';
		button.replaceChildren(legend);
	});
	await setTokens(root(page), { '--pzm-legend-font-size': '13px' });

	for (const { host, part, token } of legends) {
		const legend = page.locator(`${host} ${part}`).first();

		await expect(legend, host).toHaveCSS('font-size', '13px');

		await setTokens(page.locator(host), { [token]: '0.5' });

		await expect(legend, host).toHaveCSS('font-size', '16px');
	}
});

test('a button’s text legend takes the case and tracking of the text around it', async ({
	page,
}) => {
	const host = page.locator('#kick');

	await host.evaluate((button) => {
		const legend = document.createElement('span');

		legend.textContent = 'Kick';
		button.replaceChildren(legend);
		button.style.textTransform = 'uppercase';
		button.style.letterSpacing = '2px';
	});

	const legend = host.locator('.pzm-button-cap > span');

	await expect(legend).toHaveCSS('text-transform', 'uppercase');
	await expect(legend).toHaveCSS('letter-spacing', '2px');
});

const corners = [
	{ host: '#kick', part: '.pzm-button', size: '--pzm-button-size' },
	{ host: '#mode', part: '.pzm-segmented', size: '--pzm-segmented-size' },
	{ host: '#send', part: '.pzm-slider-cap', size: '--pzm-slider-size' },
	{ host: '#screen', part: '', size: '--pzm-screen-size' },
];
const plain = [
	'#tempo .pzm-number',
	'#wavestrip .pzm-wavestrip',
	'#waveform .pzm-waveform',
	'#spectrum .pzm-spectrum',
	'#xy .pzm-xy',
	'#envelope .pzm-envelope',
];

test(
	'the shared radius reaches the outer corner of four controls of different sizes and no plain one, and a control’s own ratio overrides it',
	{ tag: '@mobile' },
	async ({ page }) => {
		await setTokens(root(page), { '--pzm-radius': '5px' });

		// The face sits a bevel of 0.075 inside a 32px cap
		expect(
			await page
				.locator('#kick .pzm-button-cap')
				.evaluate((cap) => getComputedStyle(cap, '::before').borderTopLeftRadius),
		).toBe('2.6px');
		for (const selector of plain) {
			await expect(page.locator(selector), selector).toHaveCSS('border-top-left-radius', '0px');
		}

		for (const { host, part, size } of corners) {
			const corner = page.locator(`${host} ${part}`.trim()).first();

			await expect(corner, host).toHaveCSS('border-top-left-radius', '5px');

			await setTokens(page.locator(host), { [size]: '80px' });

			await expect(corner, host).toHaveCSS('border-top-left-radius', '5px');
		}

		await setTokens(page.locator('#kick'), { '--pzm-button-radius-ratio': '0.25' });

		await expect(page.locator('#kick .pzm-button')).toHaveCSS('border-top-left-radius', '20px');
	},
);

function readCapShadows(page: Page): Promise<Array<string>> {
	return page
		.locator('#kick .pzm-button-cap')
		.evaluate((cap) => getComputedStyle(cap).boxShadow.split(/,(?![^(]*\))/));
}

function channels(colour: string | undefined): Array<number> {
	return (colour?.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
}

// The cap eases its shadow, so each reading waits for the transition to land
test(
	'the shade pole colours a button’s cast shadow and darkens or lightens its rim',
	{ tag: '@mobile' },
	async ({ page }) => {
		const [, restRim] = await readCapShadows(page);

		await setTokens(root(page), { '--pzm-shade': 'rgb(51 102 153)' });

		await expect
			.poll(async () => {
				const [drop] = await readCapShadows(page);

				return channels(drop)
					.slice(0, 3)
					.map((channel) => Math.round(channel * 255));
			})
			.toEqual([51, 102, 153]);

		await setTokens(root(page), { '--pzm-shade': '#fff' });

		expect(restRim).toMatch(/^\s*oklab\(/);
		await expect
			.poll(async () => {
				const [, liftedRim] = await readCapShadows(page);

				return channels(liftedRim)[0];
			})
			.toBeGreaterThan((channels(restRim)[0] ?? NaN) + 0.2);
	},
);

test('the touch action token reaches a dial and a number box from a wrapper', async ({ page }) => {
	const dial = page.locator('#level .pzm-dial');
	const number = page.locator('#tempo .pzm-number');

	await expect(dial).toHaveCSS('touch-action', 'pan-x');
	await expect(number).toHaveCSS('touch-action', 'pan-x');

	await setTokens(page.locator('main'), { '--pzm-touch-action': 'none' });

	await expect(dial).toHaveCSS('touch-action', 'none');
	await expect(number).toHaveCSS('touch-action', 'none');
});

test('the shared radius reaches a readout, and the readout’s own ratio overrides it', async ({
	page,
}) => {
	const readout = page.locator('#level .pzm-dial-readout');

	await expect(readout).toHaveCSS('border-top-left-radius', '6px');

	await setTokens(root(page), { '--pzm-radius': '4px' });
	await expect(readout).toHaveCSS('border-top-left-radius', '4px');

	await setTokens(page.locator('#level'), { '--pzm-readout-radius-ratio': '0.5' });
	await expect(readout).toHaveCSS('border-top-left-radius', '12px');
});

test('the corner shape reaches a screen, its glass and a button’s cap', async ({
	browserName,
	page,
}) => {
	test.skip(browserName !== 'chromium', 'Only Chromium draws `corner-shape`');

	await setTokens(root(page), { '--pzm-corner-shape': 'superellipse(2)' });

	const screen = page.locator('#screen');

	await expect(screen).toHaveCSS('corner-shape', 'superellipse(2)');
	await expect(page.locator('#kick .pzm-button-cap')).toHaveCSS('corner-shape', 'superellipse(2)');
	expect(
		await screen.evaluate((element) =>
			getComputedStyle(element, '::after').getPropertyValue('corner-shape'),
		),
	).toBe('superellipse(2)');
});

test('a round button, by its ratio or in a ring, keeps its corners when the corner shape is set', async ({
	browserName,
	page,
}) => {
	test.skip(browserName !== 'chromium', 'Only Chromium draws `corner-shape`');

	await setTokens(root(page), { '--pzm-corner-shape': 'superellipse(2)' });
	await setTokens(page.locator('#kick'), { '--pzm-button-radius-ratio': '0.5' });

	for (const host of ['#kick', '#ring-button']) {
		for (const part of ['.pzm-button', '.pzm-button-cap']) {
			await expect(page.locator(`${host} ${part}`), `${host} ${part}`).toHaveCSS(
				'corner-shape',
				'superellipse(1)',
			);
		}
	}
});
