import type { Locator, Page } from '@playwright/test';

import { expect } from '@playwright/test';

import { drag, mouseOnly, noForcedColours } from './pointer.ts';
import { test } from './stripped.ts';

test.beforeEach(async ({ page }) => {
	await page.goto('/fixtures/form/');
});

function readFormData(page: Page): Promise<Array<[string, string]>> {
	return page.locator('#patch').evaluate((form) => {
		if (!(form instanceof HTMLFormElement)) throw new TypeError('#patch is not a form');

		return [...new FormData(form)].map(([name, value]) => [
			name,
			typeof value === 'string' ? value : value.name,
		]);
	});
}

function readBridge(host: Locator, control: string): Promise<{ bridged: number; labels: number }> {
	return host.evaluate((element, selector) => {
		const control = element.querySelector(selector);
		const ids = control?.getAttribute('aria-labelledby')?.split(' ') ?? [];
		const labelled =
			control?.ariaLabelledByElements ??
			ids.flatMap((id) => document.querySelector(`#${id}`) ?? []);
		const labels =
			'labels' in element && element.labels instanceof NodeList ? [...element.labels] : [];

		return {
			bridged: labelled.filter((label) => labels.includes(label)).length,
			labels: labels.length,
		};
	}, control);
}

// Playwright's own name computation reads only the `aria-labelledby` attribute, so this reads the browser's tree
async function readNames(page: Page): Promise<Array<string>> {
	const session = await page.context().newCDPSession(page);
	const { nodes } = await session.send('Accessibility.getFullAXTree');

	await session.detach();

	return nodes
		.filter(
			(node) =>
				!node.ignored &&
				node.name?.value &&
				!['InlineTextBox', 'StaticText'].includes(String(node.role?.value)),
		)
		.map((node) => `${String(node.role?.value)}: ${String(node.name?.value)}`);
}

function readCustomProperty(page: Page, selector: string, property: string): Promise<string> {
	return page
		.locator(selector)
		.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name).trim(), property);
}

test(
	'a label for the host, around it, or added later reaches the inner control and names it',
	{ tag: '@stripped' },
	async ({ browserName, page }) => {
		const bridges = {
			cutoff: await readBridge(page.locator('#cutoff'), '.pzm-dial'),
			link: await readBridge(page.locator('#link'), '[role="switch"]'),
			mode: await readBridge(page.locator('#mode'), '.pzm-segmented'),
			mute: await readBridge(page.locator('#mute'), '.pzm-button'),
			send: await readBridge(page.locator('#send'), '.pzm-slider'),
			sync: await readBridge(page.locator('#sync'), '[role="switch"]'),
			tempo: await readBridge(page.locator('#tempo'), '.pzm-number'),
			touchX: await readBridge(page.locator('#touch'), '[data-pzm-axis="x"]'),
			touchY: await readBridge(page.locator('#touch'), '[data-pzm-axis="y"]'),
		};

		expect(bridges).toEqual({
			cutoff: { bridged: 1, labels: 1 },
			link: { bridged: 1, labels: 1 },
			mode: { bridged: 1, labels: 1 },
			mute: { bridged: 1, labels: 1 },
			send: { bridged: 1, labels: 1 },
			sync: { bridged: 1, labels: 1 },
			tempo: { bridged: 1, labels: 1 },
			touchX: { bridged: 1, labels: 1 },
			touchY: { bridged: 1, labels: 1 },
		});

		const host = page.locator('#late');

		await host.evaluate((element) => {
			const label = document.createElement('label');

			label.htmlFor = element.id;
			label.textContent = 'Late';
			element.before(label);
		});
		await host.locator('.pzm-dial').focus();

		expect(await readBridge(host, '.pzm-dial')).toEqual({ bridged: 1, labels: 1 });

		// Only Chromium exposes its accessibility tree, where the host adds no node
		if (browserName !== 'chromium') return;

		const names = await readNames(page);
		const labelled = names.filter((name) =>
			/: (Cutoff|Send|Sync|Link|Tempo|Mute|Mode|Touch|Late)$/.test(name),
		);

		expect(labelled.toSorted((first, second) => first.localeCompare(second))).toEqual([
			'button: Mute',
			'radiogroup: Mode',
			'slider: Cutoff',
			'slider: Late',
			'slider: Send',
			'slider: Touch',
			'spinbutton: Tempo',
			'switch: Link',
			'switch: Sync',
		]);
	},
);

test('a label click focuses the value control and the segmented control, flips a bare switch, and presses the button once', async ({
	page,
}) => {
	await page.locator('label[for="cutoff"]').click();
	await expect(page.locator('#cutoff .pzm-dial')).toBeFocused();

	await page.locator('label[for="mode"]').click();
	await expect(page.locator('#mode [aria-checked="true"]')).toBeFocused();

	await page.locator('label[for="sync"]').click();
	await expect(page.locator('#sync [role="switch"]')).toHaveAttribute('aria-checked', 'true');

	await page.locator('label[for="link"]').click();
	await expect(page.locator('#link [role="switch"]')).toHaveAttribute('aria-checked', 'true');

	const button = page.locator('#mute .pzm-button');

	await page.getByText('Mute', { exact: true }).click();
	await expect(button).toHaveAttribute('aria-pressed', 'true');

	// Inside a wrapping label, Firefox follows a click on the control with one on the host
	await button.click();
	await expect(button).toHaveAttribute('aria-pressed', 'false');
});

test('the form submits each value, a latching button only when pressed, and a reset returns every control to its attributes', async ({
	page,
}) => {
	const initial: Array<[string, string]> = [
		['cutoff', '40'],
		['send', '30'],
		['tempo', '120'],
		['solo', 'yes'],
		['mode', 'lp'],
		['assign', 'x'],
		['route', 'in'],
		['late', '10'],
		['touch.x', '40'],
		['touch.y', '60'],
		['position', '150'],
		['loop.start', '60'],
		['loop.end', '90'],
		['detail', '90'],
	];

	expect(await readFormData(page)).toEqual(initial);

	await page.locator('#cutoff .pzm-dial').press('ArrowUp');
	await page.locator('#tempo .pzm-number').press('ArrowDown');
	await page.locator('#mute .pzm-button').click();
	await page.locator('#solo .pzm-button').click();
	await page.getByRole('radio', { name: 'HP' }).click();
	await page.locator('#sync [role="switch"]').click();
	await page.getByRole('radio', { name: 'Y' }).click();
	await page.locator('#link [role="switch"]').click();
	await page.getByRole('radio', { name: 'Out' }).click();
	await page.locator('#touch [data-pzm-axis="x"]').press('ArrowUp');
	await page.locator('#touch [data-pzm-axis="y"]').press('ArrowRight');
	await page.locator('#position .pzm-wavestrip-canvas').press('ArrowRight');
	await page.locator('#position .pzm-region').press('ArrowRight');
	await page.locator('#detail .pzm-waveform').press('ArrowLeft');

	expect(await readFormData(page)).toEqual([
		['cutoff', '45'],
		['send', '30'],
		['tempo', '119.5'],
		['mute', 'on'],
		['mode', 'hp'],
		['sync', 'on'],
		['assign', 'y'],
		['link', 'on'],
		['route', 'out'],
		['late', '10'],
		['touch.x', '45'],
		['touch.y', '61'],
		['position', '155'],
		['loop.start', '65'],
		['loop.end', '95'],
		['detail', '88'],
	]);

	await page.locator('#patch').evaluate((form) => {
		if (form instanceof HTMLFormElement) form.reset();
	});

	for (const [control, name, value] of [
		[page.locator('#cutoff .pzm-dial'), 'aria-valuenow', '40'],
		[page.locator('#tempo .pzm-number'), 'aria-valuenow', '120'],
		[page.locator('#mute .pzm-button'), 'aria-pressed', 'false'],
		[page.locator('#solo .pzm-button'), 'aria-pressed', 'true'],
		[page.getByRole('radio', { name: 'LP' }), 'aria-checked', 'true'],
		[page.locator('#sync [role="switch"]'), 'aria-checked', 'false'],
		[page.getByRole('radio', { name: 'X' }), 'aria-checked', 'true'],
		[page.locator('#link [role="switch"]'), 'aria-checked', 'false'],
		[page.getByRole('radio', { exact: true, name: 'In' }), 'aria-checked', 'true'],
		[page.locator('#touch [data-pzm-axis="x"]'), 'aria-valuenow', '40'],
		[page.locator('#touch [data-pzm-axis="y"]'), 'aria-valuenow', '60'],
		[page.locator('#position .pzm-wavestrip-canvas'), 'aria-valuenow', '150'],
		[page.locator('#detail .pzm-waveform'), 'aria-valuenow', '90'],
	] as const) {
		await expect(control).toHaveAttribute(name, value);
	}
	expect(await readFormData(page)).toEqual(initial);
});

test('a disabled fieldset disables the dial inside it until re-enabled', async ({
	isMobile,
	page,
}) => {
	test.skip(isMobile, mouseOnly);

	const host = page.locator('#drive');
	const control = host.locator('.pzm-dial');

	await expect(control).not.toHaveAttribute('tabindex');
	await expect(control).toHaveAttribute('aria-disabled', 'true');
	await drag(page, control, { x: 0, y: -32 });
	await host.evaluate((element: HTMLElement) => {
		element.focus();
	});
	await page.keyboard.press('ArrowUp');
	await expect(control).toHaveAttribute('aria-valuenow', '50');
	await expect(control).not.toBeFocused();

	await page.locator('#rack').evaluate((fieldset) => {
		if (fieldset instanceof HTMLFieldSetElement) fieldset.disabled = false;
	});

	await expect(control).toHaveAttribute('tabindex', '0');
	await expect(control).not.toHaveAttribute('aria-disabled');
	await drag(page, control, { x: 0, y: -32 });
	await expect(control).toHaveAttribute('aria-valuenow', '70');
	expect(await readFormData(page)).toContainEqual(['drive', '70']);
});

test('a dial in a disabled fieldset takes the disabled look, forced colours included', async ({
	browserName,
	page,
}) => {
	const lit = (selector: string): Promise<string> =>
		readCustomProperty(page, `${selector} .pzm-dial`, '--_pzm-dial-lit');

	expect(await lit('#drive')).toBe(await lit('#held'));
	expect(await lit('#drive')).not.toBe(await lit('#cutoff'));

	test.skip(browserName === 'webkit', noForcedColours);

	await page.emulateMedia({ forcedColors: 'active' });

	expect(await readCustomProperty(page, '#drive .pzm-dial', '--_pzm-ink')).toBe('GrayText');
	expect(await readCustomProperty(page, '#cutoff .pzm-dial', '--_pzm-ink')).not.toBe('GrayText');
});

// Firefox hands a state to the wrong control when tags upgrade out of document order, as this fixture's do
test('back navigation restores what each control held, never what another held', async ({
	browserName,
	page,
}) => {
	const controls = ['cutoff', 'mode', 'mute', 'send', 'solo'] as const;
	const original = { cutoff: '40', mode: 'lp', mute: 'false', send: '30', solo: 'true' };
	const changed = { cutoff: '45', mode: 'hp', mute: 'true', send: '31', solo: 'false' };

	await page.locator('#cutoff .pzm-dial').press('ArrowUp');
	await page.locator('#send .pzm-slider').press('ArrowUp');
	await page.locator('#mute .pzm-button').click();
	await page.locator('#solo .pzm-button').click();
	await page.getByRole('radio', { name: 'HP' }).click();
	await page.goto('/fixtures/docked/');
	await page.goBack();
	await expect(page.locator('#send .pzm-slider')).toHaveAttribute('aria-valuenow');

	const reads = {
		cutoff: ['#cutoff .pzm-dial', 'aria-valuenow'],
		mode: ['#mode [aria-checked="true"] [data-pzm-value]', 'data-pzm-value'],
		mute: ['#mute .pzm-button', 'aria-pressed'],
		send: ['#send .pzm-slider', 'aria-valuenow'],
		solo: ['#solo .pzm-button', 'aria-pressed'],
	} as const;
	const held = Object.fromEntries(
		await Promise.all(
			controls.map(async (control) => {
				const [selector, name] = reads[control];

				return [control, await page.locator(selector).getAttribute(name)] as const;
			}),
		),
	);

	for (const control of controls) {
		expect([original[control], changed[control]], control).toContain(held[control]);
	}
	if (browserName !== 'firefox') expect(held).toEqual(changed);
});

test('back navigation restores an XY pad, a bare switch and toggle, a number box, both wave controls and a region', async ({
	browserName,
	page,
}) => {
	const reads = {
		detail: ['#detail .pzm-waveform', 'aria-valuenow'],
		link: ['#link [role="switch"]', 'aria-checked'],
		loop: ['#position .pzm-region', 'aria-valuenow'],
		position: ['#position .pzm-wavestrip-canvas', 'aria-valuenow'],
		sync: ['#sync [role="switch"]', 'aria-checked'],
		tempo: ['#tempo .pzm-number', 'aria-valuenow'],
		touchX: ['#touch [data-pzm-axis="x"]', 'aria-valuenow'],
		touchY: ['#touch [data-pzm-axis="y"]', 'aria-valuenow'],
	} as const;
	const original = {
		detail: '90',
		link: 'false',
		loop: '60',
		position: '150',
		sync: 'false',
		tempo: '120',
		touchX: '40',
		touchY: '60',
	};
	const changed = {
		detail: '92',
		link: 'true',
		loop: '65',
		position: '155',
		sync: 'true',
		tempo: '120.5',
		touchX: '45',
		touchY: '61',
	};

	await page.locator('#tempo .pzm-number').press('ArrowUp');
	await page.locator('#touch [data-pzm-axis="x"]').press('ArrowRight');
	await page.locator('#touch [data-pzm-axis="x"]').press('ArrowUp');
	await page.locator('#position .pzm-wavestrip-canvas').press('ArrowRight');
	await page.locator('#position .pzm-region').press('ArrowRight');
	await page.locator('#detail .pzm-waveform').press('ArrowRight');
	await page.locator('#sync [role="switch"]').click();
	await page.locator('#link [role="switch"]').click();
	await page.goto('/fixtures/docked/');
	await page.goBack();
	await expect(page.locator('#tempo .pzm-number')).toHaveAttribute('aria-valuenow');

	const controls = [
		'detail',
		'link',
		'loop',
		'position',
		'sync',
		'tempo',
		'touchX',
		'touchY',
	] as const;
	const held = Object.fromEntries(
		await Promise.all(
			controls.map(async (control) => {
				const [selector, name] = reads[control];

				return [control, await page.locator(selector).getAttribute(name)] as const;
			}),
		),
	);

	for (const control of controls) {
		expect([original[control], changed[control]], control).toContain(held[control]);
	}
	if (browserName !== 'firefox') expect(held).toEqual(changed);
});

test('a value whose position is disabled afterwards is still submitted', async ({ page }) => {
	await page.locator('#route > [data-pzm-value="in"]').evaluate((child) => {
		child.toggleAttribute('data-pzm-disabled', true);
	});
	await expect(page.getByRole('radio', { name: 'In' })).toBeDisabled();

	const route = await page
		.locator('#route')
		.evaluate((control) => new FormData(control.closest('form') ?? undefined).get('route'));

	expect(route).toBe('in');
});
