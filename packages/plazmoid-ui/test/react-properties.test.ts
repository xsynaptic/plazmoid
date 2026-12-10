import type { ReactNode } from 'react';
import type { Root } from 'react-dom/client';

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, assert, expect, test } from 'vitest';

import '#define/dial.ts';
import '#define/meter.ts';
import '#define/number.ts';
import '#define/slider.ts';
import '#define/xy.ts';

import { nextTask, pressKey } from './helpers.ts';

// React warns about updates outside `act` unless told it runs in a test
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let root: Root | undefined;

afterEach(() => {
	act(() => {
		root?.unmount();
	});
	root = undefined;
});

async function render(node: ReactNode): Promise<void> {
	if (!root) {
		document.body.innerHTML = '<div id="root"></div>';

		const container = document.querySelector('#root');
		assert(container, 'The container is missing');

		root = createRoot(container);
	}
	act(() => {
		root?.render(node);
	});
	await nextTask();
}

function read(selector: string, property: string): unknown {
	const host = document.querySelector(selector);
	assert(host, `No ${selector}`);

	return Reflect.get(host, property);
}

// React sets a prop as a property once the element is defined, so these strings never pass through an attribute
test('a client render with string props sets each value control, snapped to its step', async () => {
	await render(
		createElement(
			'main',
			undefined,
			createElement('pzm-dial', { max: '90', min: '10', step: '5', value: '42' }),
			createElement('pzm-slider', { max: '90', min: '10', modulationValue: '60', value: '70' }),
			createElement('pzm-number', { max: '90', min: '10', step: '0.5', value: '33.3' }),
		),
	);

	expect(read('pzm-dial', 'value')).toBe(40);
	expect(read('pzm-slider', 'value')).toBe(70);
	expect(read('pzm-slider', 'modulationValue')).toBe(60);
	expect(read('pzm-number', 'value')).toBe(33.5);
});

// React sets props in key order, so `y` lands before the bounds that admit it
test('a client render with string props sets both values of an XY pad and a meter level', async () => {
	await render(
		createElement(
			'main',
			undefined,
			createElement('pzm-xy', { x: '25.4', xMin: '-50', y: '150', yMax: '200', yMin: '100' }),
			createElement('pzm-meter', { level: '0.5' }),
		),
	);

	expect([read('pzm-xy', 'x'), read('pzm-xy', 'y')]).toEqual([25, 150]);
	expect(read('pzm-meter', 'level')).toBe(0.5);
});

test('a blank or unreadable string leaves the value where it was', async () => {
	await render(createElement('pzm-dial', { min: '10', value: '42' }));

	const dial = document.querySelector('pzm-dial');
	assert(dial, 'No dial');

	Reflect.set(dial, 'value', '');
	Reflect.set(dial, 'value', ' ');
	Reflect.set(dial, 'value', 'loud');

	expect(dial.value).toBe(42);
});

test('a value set before its bounds is snapped again as they change', async () => {
	await render(createElement('pzm-dial', {}));

	const dial = document.querySelector('pzm-dial');
	assert(dial, 'No dial');

	dial.value = 152;
	expect(dial.value).toBe(100);

	dial.max = 200;
	expect(dial.value).toBe(152);

	dial.step = 5;
	expect(dial.value).toBe(150);

	dial.step = 1;
	expect(dial.value).toBe(152);
});

test('a value moved by a key stays where it landed when the step changes', async () => {
	await render(createElement('pzm-dial', { step: '5', value: '42' }));

	const dial = document.querySelector('pzm-dial');
	const control = dial?.querySelector<HTMLElement>('.pzm-dial');
	assert(dial && control, 'No dial');

	pressKey(control, 'ArrowUp');
	expect(dial.value).toBe(45);

	dial.step = 1;
	expect(dial.value).toBe(45);
});

test('a removed prop puts the value back on its attribute or its minimum, and clears a modulation value', async () => {
	await render(
		createElement(
			'main',
			undefined,
			createElement('pzm-slider', { min: '10', modulationValue: '60', value: '70' }),
			createElement('pzm-xy', { x: '25', xMin: '-50', y: '75' }),
		),
	);
	await render(
		createElement(
			'main',
			undefined,
			createElement('pzm-slider', { min: '10' }),
			createElement('pzm-xy', { xMin: '-50', y: '75' }),
		),
	);

	expect(read('pzm-slider', 'value')).toBe(10);
	expect(read('pzm-slider', 'modulationValue')).toBeUndefined();
	expect([read('pzm-xy', 'x'), read('pzm-xy', 'y')]).toEqual([-50, 75]);
});
