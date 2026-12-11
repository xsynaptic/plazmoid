import { readdirSync } from 'node:fs';
import path from 'node:path';
import { assert, expect, test } from 'vitest';

import '#define.ts';

import { mountControl, nextTask } from './helpers.ts';

const definitions = readdirSync(path.join(import.meta.dirname, '../src/define'));

function drawnPart(host: HTMLElement): Element | null {
	return host.querySelector(`:scope > .pzm-${host.dataset.pzmElement ?? ''}`);
}

const drawnTags = definitions
	.map((file) => `pzm-${path.basename(file, '.ts')}`)
	.filter(
		(tag) =>
			customElements.get(tag) !== undefined &&
			Reflect.get(document.createElement(tag), 'control') instanceof HTMLElement,
	);

function styleOf(selector: string, name: string): string | undefined {
	return document.querySelector<HTMLElement>(selector)?.style.getPropertyValue(name);
}

function optionsOf(root: Element): Array<[string, boolean]> {
	return [...root.querySelectorAll('.pzm-segmented-cap')].map((cap) => [
		cap.textContent.trim(),
		cap.closest('button')?.getAttribute('aria-checked') === 'true',
	]);
}

test('a meter whose control is removed puts it back and draws on it', async () => {
	const { control, host } = mountControl('pzm-meter', 'min="20" max="120"');

	control.remove();
	await nextTask();
	host.value = 45;

	expect(host.querySelector('.pzm-meter')).toBe(control);
	expect(styleOf('pzm-meter > .pzm-meter', '--_pzm-meter-bar')).toBe('0.25');
});

test('an XY pad emptied by innerHTML puts its control back and draws on it', async () => {
	const { control, host } = mountControl('pzm-xy', 'x-min="-50" x-max="50" y-max="10"');

	host.replaceChildren();
	await nextTask();
	host.x = 25;

	expect(host.querySelector('.pzm-xy')).toBe(control);
	expect(styleOf('pzm-xy > .pzm-xy', '--_pzm-xy-x')).toBe('0.75');
});

const morphs = {
	'its attributes': (host: HTMLElement) => {
		delete host.dataset.pzmElement;
	},
	'its attributes and children': (host: HTMLElement) => {
		delete host.dataset.pzmElement;
		host.replaceChildren();
	},
};

test.each([
	['pzm-xy', 'xy', 'its attributes'],
	['pzm-xy', 'xy', 'its attributes and children'],
	['pzm-segmented', 'segmented', 'its attributes'],
	['pzm-segmented', 'segmented', 'its attributes and children'],
] as const)(
	'a morph that strips %s of %s puts back its element attribute',
	async (tag, kind, morph) => {
		const { host } = mountControl(tag, '');

		morphs[morph](host);
		await nextTask();

		expect(host.dataset.pzmElement).toBe(kind);
	},
);

test('a morph that replaces the options of a segmented control leaves one group, redrawn', async () => {
	const { control, host } = mountControl(
		'pzm-segmented',
		'value="bp"',
		'<span data-pzm-value="lp">LP</span><span data-pzm-value="bp">BP</span>',
	);

	await nextTask();
	host.innerHTML =
		'<span data-pzm-value="bp">Band</span><span data-pzm-value="hp">High</span><div class="pzm-segmented"></div>';
	await nextTask();

	expect([...host.querySelectorAll('.pzm-segmented')]).toEqual([control]);
	expect(optionsOf(control)).toEqual([
		['Band', true],
		['High', false],
	]);
});

test('a number box parsed from its own outerHTML holds one control showing its value', async () => {
	const { host } = mountControl('pzm-number', 'min="10" max="90" step="5" value="35"');

	document.body.innerHTML = host.outerHTML;
	await nextTask();

	const controls = document.querySelectorAll('.pzm-number');

	expect(controls).toHaveLength(1);
	expect(controls[0]?.getAttribute('aria-valuenow')).toBe('35');
	expect(controls[0]).not.toBe(host.querySelector('.pzm-number'));
});

test('a segmented control parsed from its own outerHTML holds one group and one copy of each option', async () => {
	const { host } = mountControl(
		'pzm-segmented',
		'value="hp"',
		'<span data-pzm-value="lp">LP</span><span data-pzm-value="hp">HP</span>',
	);

	await nextTask();
	document.body.innerHTML = host.outerHTML;
	await nextTask();

	expect(document.querySelectorAll('.pzm-segmented')).toHaveLength(1);
	expect(optionsOf(document.body)).toEqual([
		['LP', false],
		['HP', true],
	]);
});

test.each(drawnTags)(
	'%s puts back its control and its element attribute after a morph deletes both',
	async (tag) => {
		document.body.innerHTML = `<${tag}></${tag}>`;
		const host = document.querySelector<HTMLElement>(tag);
		const control = host && drawnPart(host);
		const kind = host?.dataset.pzmElement;
		assert(host && control, `The ${tag} drew no control`);

		delete host.dataset.pzmElement;
		host.replaceChildren();
		await nextTask();

		expect(host.dataset.pzmElement).toBe(kind);
		expect(drawnPart(host)).toBe(control);
	},
);
