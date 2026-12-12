import { expect, test, vi } from 'vitest';

import type { ValueAxis } from '#elements/value-axis.ts';
import type { DragGrab, LineTravel } from '#elements/value-drag.ts';
import type { PressArbiter } from '#lib/press-arbiter.ts';
import type { ValueSpec } from '#lib/value-mapping.ts';
import type { ValueModel } from '#lib/value-model.ts';

import { fieldGrab } from '#elements/field-drag.ts';
import { createReveal } from '#elements/reveal.ts';
import { createValueDrag, lineGrab } from '#elements/value-drag.ts';
import { createDoublePress } from '#lib/double-press.ts';
import { bindPresses } from '#lib/press-arbiter.ts';
import { createValueModel } from '#lib/value-model.ts';

import { pointerAt } from './helpers.ts';

function modelAt(value: number, spec: Partial<ValueSpec> = {}): ValueModel {
	const model = createValueModel(() => ({
		isNotched: false,
		isWrapping: false,
		max: 120,
		min: 20,
		step: 0.5,
		taper: 'linear',
		...spec,
	}));

	model.write(value);

	return model;
}

interface Dragged {
	control: HTMLElement;
	log: Array<string>;
	presses: PressArbiter;
}

function bindGrab(makeGrab: (control: HTMLElement) => DragGrab): Dragged {
	const control = document.createElement('div');
	const log: Array<string> = [];
	const note = (entry: string): void => {
		log.push(entry);
	};
	const toggleState = (state: string, isOn: boolean): void => {
		note(`${state} ${String(isOn)}`);
	};
	const drag = createValueDrag<DragGrab>({
		doublePress: createDoublePress(),
		grab: () => makeGrab(control),
		input: ({ models }, next) => {
			models.value?.input(next.value ?? NaN);
			models.x?.input(next.x ?? NaN);
			models.y?.input(next.y ?? NaN);
			note(`input ${Object.values(next).filter(Number.isFinite).join(' ')}`);
		},
		lift: (_event, { isEngaged }) => {
			note(`lift ${isEngaged ? 'drag' : 'press'}`);
		},
		release: (_grab, moved) => {
			note(`release [${moved.join(' ')}]`);
		},
		reveal: createReveal(control, control, { changed: vi.fn(), toggleState }),
		toggleState,
	});
	const presses = bindPresses(control, { owners: [drag] }, new AbortController().signal);

	return { control, log, presses };
}

function bindLine(model: ValueModel, extra: Partial<LineTravel> = {}, detent?: number): Dragged {
	const axis: ValueAxis = {
		default: vi.fn<ValueAxis['default']>(),
		detent: () => detent,
		keyTarget: vi.fn<ValueAxis['keyTarget']>(),
		model,
		spoken: () => ({ now: model.value, text: undefined }),
	};

	return bindGrab((control) =>
		lineGrab({ position: (event) => event.clientX, travelPx: 200, ...extra }, { axis, control }),
	);
}

function bindField(x: ValueModel, y: ValueModel, isFlipped = false): Dragged {
	return bindGrab(() =>
		fieldGrab({ x: { model: x, travelPx: 200 }, y: { model: y, travelPx: 100 } }, isFlipped),
	);
}

test('a drag grabs, engages, lets go and lifts in that order', () => {
	const { control, log } = bindLine(modelAt(40));

	pointerAt(control, 'pointerdown', { clientX: 10 });
	pointerAt(control, 'pointermove', { clientX: 30 });
	pointerAt(control, 'pointerup', { clientX: 30 });

	expect(log).toEqual([
		'dragging true',
		'dragging true',
		'revealed true',
		'input 50',
		'dragging false',
		'revealed false',
		'cancelling false',
		'release [value]',
		'lift drag',
	]);
});

test('a jump is written at the press, and a cancel goes back to before it', () => {
	const model = modelAt(40);
	const { control, log } = bindLine(model, { fromProportion: 0.5, jump: 70 });

	pointerAt(control, 'pointerdown', { clientX: 10 });
	expect(model.value).toBe(70);

	pointerAt(control, 'pointermove', { clientX: 20 });
	expect(model.value).toBe(75);

	pointerAt(control, 'pointercancel');
	expect(model.value).toBe(40);
	expect(log).toContain('release []');
});

test('the cancel zone conceals before the value goes back, and reveals after it returns', () => {
	const model = modelAt(40);
	const { control, log } = bindLine(model, { outside: (event) => event.clientY > 50 });

	pointerAt(control, 'pointerdown', { clientX: 10 });
	pointerAt(control, 'pointermove', { clientX: 30 });
	log.length = 0;

	pointerAt(control, 'pointermove', { clientX: 40, clientY: 60 });
	pointerAt(control, 'pointermove', { clientX: 50, clientY: 70 });
	expect(model.value).toBe(40);

	pointerAt(control, 'pointermove', { clientX: 50, clientY: 20 });
	expect(log).toEqual([
		'cancelling true',
		'revealed false',
		'input 40',
		'input 40',
		'cancelling false',
		'input 60',
		'revealed true',
	]);
});

function cancelPointer({ control }: Dragged): void {
	pointerAt(control, 'pointercancel');
}

test.each([
	{ by: 'a pointer cancel', expected: 40, finish: cancelPointer, isKeptOnCancel: false },
	{ by: 'a pointer cancel', expected: 50, finish: cancelPointer, isKeptOnCancel: true },
	{
		by: 'abandoning',
		expected: 40,
		finish: ({ presses }: Dragged) => {
			presses.abandon();
		},
		isKeptOnCancel: true,
	},
])(
	'$by with isKeptOnCancel $isKeptOnCancel leaves the value at $expected',
	({ expected, finish, isKeptOnCancel }) => {
		const model = modelAt(40);
		const dragged = bindLine(model, { isKeptOnCancel });

		pointerAt(dragged.control, 'pointerdown', { clientX: 10 });
		pointerAt(dragged.control, 'pointermove', { clientX: 30 });
		finish(dragged);

		expect(model.value).toBe(expected);
	},
);

test('a drag pushed past a limit turns back from the limit at once', () => {
	const model = modelAt(40);

	model.setLimit([30, 60]);

	const { control } = bindLine(model);

	pointerAt(control, 'pointerdown', { clientX: 0 });
	pointerAt(control, 'pointermove', { clientX: 190 });
	expect(model.value).toBe(60);

	pointerAt(control, 'pointermove', { clientX: 180 });
	expect(model.value).toBe(55);
});

test('a drag holds on a detent for its zone', () => {
	const model = modelAt(40);
	const { control } = bindLine(model, {}, 50);
	const landed: Array<number> = [];

	pointerAt(control, 'pointerdown', { clientX: 0 });
	for (const clientX of [20, 28, 30]) {
		pointerAt(control, 'pointermove', { clientX });
		landed.push(model.value);
	}

	expect(landed).toEqual([50, 50, 51]);
});

test('sideways travel engages a field and leaves a line a press', () => {
	const line = bindLine(modelAt(40));
	const field = bindField(modelAt(40), modelAt(40));

	for (const { control } of [line, field]) {
		pointerAt(control, 'pointerdown', { clientX: 10, clientY: 10 });
		pointerAt(control, 'pointermove', { clientX: 12, clientY: 13 });
		pointerAt(control, 'pointerup', { clientX: 12, clientY: 13 });
	}

	expect(line.log.at(-1)).toBe('lift press');
	expect(field.log.at(-1)).toBe('lift drag');
});

test('a field says which of its values moved, and a flipped one raises y as the pointer goes down', () => {
	const x = modelAt(40);
	const y = modelAt(40);
	const { control, log } = bindField(x, y, true);

	pointerAt(control, 'pointerdown', { clientX: 10, clientY: 10 });
	pointerAt(control, 'pointermove', { clientX: 10, clientY: 30 });
	pointerAt(control, 'pointerup', { clientX: 10, clientY: 30 });

	expect([x.value, y.value]).toEqual([40, 60]);
	expect(log).toContain('release [y]');
});
