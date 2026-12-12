import { expect, test, vi } from 'vitest';

import type { ValueAxis } from '#elements/value-axis.ts';

import { valueAxis } from '#elements/value-axis.ts';

type Options = Parameters<typeof valueAxis>[2];

function axisOf(
	attributes: string,
	options: Partial<Options> = {},
	prefix: '' | 'x-' = '',
): ValueAxis {
	const host = document.createElement('div');

	host.innerHTML = `<div ${attributes}></div>`;

	const element = host.firstElementChild;
	if (!(element instanceof HTMLElement)) throw new TypeError('No element');

	return valueAxis(element, prefix, { speak: vi.fn<Options['speak']>(), ...options });
}

test('a prefixed axis reads its own attributes and none of the bare ones', () => {
	const { default: initial, model } = axisOf(
		'default="7" max="9" min="1" x-default="30" x-max="80" x-min="20" x-step="2.5"',
		{},
		'x-',
	);

	expect(model.mapping().bounds).toEqual([20, 80]);
	expect(model.mapping().snap(31)).toBe(30);
	expect(initial()).toBe(30);
});

test('detent, notches and positions come only from the stops an axis is given', () => {
	const attributes = 'detent="5" notched positions="1 4 9"';
	const bare = axisOf(attributes);
	const stopped = axisOf(attributes, {
		stops: () => ({ detent: 4, isNotched: true, positions: [1, 4, 9] }),
	});

	expect(bare.detent()).toBeUndefined();
	expect(bare.model.mapping().positionCount).toBeUndefined();
	expect(stopped.detent()).toBe(4);
	expect(stopped.model.mapping().positionCount).toBe(3);
});

test('a key moves from the value or from where it is told, by the key step once one is set', () => {
	const { keyTarget, model } = axisOf('max="50" min="-50" step="0.5" x-key-step="9"');
	const stepped = axisOf('key-step="5" max="50" min="-50" step="0.5"');

	model.write(10);
	expect(keyTarget('ArrowUp')).toBe(10.5);
	expect(keyTarget('ArrowDown', -20)).toBe(-20.5);
	expect(stepped.keyTarget('ArrowUp', 10)).toBe(15);
	expect(stepped.keyTarget('Delete')).toBeUndefined();
});

test('the spoken value rounds to its step and is worded once, until the value or the formatter changes', () => {
	const format = vi.fn((value: number) => `${String(value)} Hz`);
	const speak = vi.fn<Options['speak']>(() => format);
	const { model, spoken } = axisOf('max="1000" min="20" spoken-step="10"', { speak });

	model.write(443);
	expect(spoken()).toMatchObject({ now: 440, text: '440 Hz' });

	model.write(441);
	spoken();
	expect(format).toHaveBeenCalledOnce();
	expect(model.value).toBe(441);

	speak.mockReturnValue((value) => `${String(value)} hertz`);
	expect(spoken().text).toBe('440 hertz');

	speak.mockReturnValue(undefined);
	expect(spoken()).toMatchObject({ now: 440, text: undefined });
});
