import { expect, test, vi } from 'vitest';

import '#define/xy.ts';
import { requireChild } from '#element/render.ts';
import { PzmXy } from '#elements/xy.ts';

import { drawnMarkup, pointerAt, pressKey, recordEvents } from './helpers.ts';

vi.hoisted(() => {
	Object.defineProperty(navigator, 'platform', { value: 'Win32' });
});

interface Pad {
	box: HTMLElement;
	parent: HTMLElement;
	puck: HTMLElement;
	xy: PzmXy;
}

function mountXy(attributes: string): Pad {
	document.body.innerHTML = `<div><pzm-xy ${attributes}></pzm-xy></div>`;

	const parent = requireChild(document.body, 'div', HTMLDivElement);
	const field = requireChild(parent, '.pzm-xy-field', HTMLDivElement);
	const puck = requireChild(parent, '.pzm-xy-puck', HTMLDivElement);

	vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 220, 120));
	vi.spyOn(puck, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 20, 20));

	return {
		box: requireChild(parent, '.pzm-xy', HTMLDivElement),
		parent,
		puck,
		xy: requireChild(parent, 'pzm-xy', PzmXy),
	};
}

const offset =
	'x="0" x-min="-50" x-max="50" x-step="0.5" y="150" y-min="100" y-max="200" y-step="2"';

test('a press on the field puts each value at the pointer, on its own mapping, with up as more', () => {
	const { box, xy } = mountXy(
		'x-min="20" x-max="20000" x-taper="log" y-min="-24" y-max="24" y-step="0.5"',
	);

	pointerAt(box, 'pointerdown', { clientX: 110, clientY: 35 });

	expect([xy.x, xy.y]).toEqual([632, 12]);
});

test('each value and origin is drawn at its proportion of its own range, an unset origin at the minimum', () => {
	const { box } = mountXy(
		'x="-25" x-min="-50" x-max="50" y="180" y-min="100" y-max="200" y-origin="125"',
	);
	const style = (name: string): string => box.style.getPropertyValue(`--_pzm-xy-${name}`);

	expect([style('x'), style('y')]).toEqual(['0.25', '0.8']);
	expect([style('x-origin'), style('y-origin')]).toEqual(['0', '0.25']);
});

test('a pad set up before it is appended holds its values, and then draws as one mounted from markup', () => {
	const xy = document.createElement('pzm-xy');

	for (const [, name = '', value = ''] of offset.matchAll(/([\w-]+)="([^"]*)"/g)) {
		xy.setAttribute(name, value);
	}
	xy.y = 171;
	expect([xy.x, xy.y]).toEqual([0, 172]);

	document.body.replaceChildren(xy);
	const appended = drawnMarkup(xy.querySelector('.pzm-xy'));
	const { box, xy: mounted } = mountXy(offset);

	mounted.y = 171;
	expect(appended).toBe(drawnMarkup(box));
});

test('a pad set up before it is appended formats nothing until it draws', () => {
	const xy = document.createElement('pzm-xy');
	const format = vi.fn(String);

	xy.formatValue = format;
	xy.x = 40;
	expect(format).not.toHaveBeenCalled();

	document.body.replaceChildren(xy);
	expect(format).toHaveBeenCalledWith(40, 'x');
});

test('a value waits for its range, and an unset value rests at its own minimum', () => {
	const { xy } = mountXy('x="150" x-max="200" y-min="10"');

	expect([xy.x, xy.y]).toEqual([150, 10]);
});

test('a step changed after the first render snaps the next value by it', () => {
	const { xy } = mountXy(offset);

	xy.setAttribute('x-step', '4');
	xy.x = 11;

	expect(xy.x).toBe(10);
});

test('a press on the puck moves nothing until the pointer travels', () => {
	const { puck, xy } = mountXy(offset);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 62, clientY: 80 });
	expect([xy.x, xy.y, xy.revealed]).toEqual([0, 150, false]);

	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 70 });
	expect([xy.x, xy.y]).toEqual([10, 160]);
});

test('a drag reports input per move and one change, and owns both values until it ends', () => {
	const { parent, puck, xy } = mountXy(offset);
	const events = recordEvents(parent);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 70 });
	xy.x = 5;
	xy.setAttribute('y', '110');
	expect([xy.x, xy.y]).toEqual([10, 160]);

	pointerAt(puck, 'pointerup', { clientX: 80, clientY: 70 });
	expect(events).toEqual(['input', 'input', 'change']);

	xy.x = 5;
	expect(xy.x).toBe(5);
});

test('pointercancel puts both values back and reports no change', () => {
	const { parent, puck, xy } = mountXy(offset);
	const events = recordEvents(parent);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 70 });
	pointerAt(puck, 'pointercancel', { clientX: 80, clientY: 70 });
	pointerAt(puck, 'lostpointercapture', { clientX: 80, clientY: 70 });

	expect([xy.x, xy.y]).toEqual([0, 150]);
	expect(events).toEqual(['input', 'input']);
});

test('Alt holds the drag to one axis, and Shift moves both a tenth as far', () => {
	const { puck, xy } = mountXy(offset);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { altKey: true, clientX: 90, clientY: 70 });
	expect([xy.x, xy.y]).toEqual([15, 150]);

	pointerAt(puck, 'pointermove', { clientX: 110, clientY: 50, shiftKey: true });
	expect([xy.x, xy.y]).toEqual([16, 152]);
});

test('off Apple platforms, a Ctrl-click returns only the axis that has a default, as one change', () => {
	const { box, parent, xy } = mountXy(`${offset} x-default="25"`);
	const events = recordEvents(parent);

	pointerAt(box, 'pointerdown', { clientX: 200, clientY: 20, ctrlKey: true });

	expect([xy.x, xy.y]).toEqual([25, 150]);
	expect(events).toEqual(['input', 'change']);
});

test('a press and a Ctrl-click each report their pointer type through input and change, then drop it', () => {
	const { box, parent, xy } = mountXy(`${offset} x-default="25"`);
	const reported: Array<string> = [];

	for (const type of ['input', 'change']) {
		parent.addEventListener(type, () => {
			reported.push(`${type}:${String(xy.pointerType)}`);
		});
	}
	pointerAt(box, 'pointerdown', { clientX: 200, clientY: 20, pointerType: 'pen' });
	pointerAt(box, 'pointerup', { clientX: 200, clientY: 20, pointerType: 'pen' });
	expect(reported).toEqual(['input:pen', 'change:pen']);
	expect(xy.pointerType).toBeUndefined();

	pointerAt(box, 'pointerdown', {
		clientX: 200,
		clientY: 20,
		ctrlKey: true,
		pointerType: 'mouse',
	});
	expect(reported.slice(2)).toEqual(['input:mouse', 'change:mouse']);
	expect(xy.pointerType).toBeUndefined();
});

test('off Apple platforms, a press with the Meta key down is an ordinary press', () => {
	const { box, xy } = mountXy(`${offset} x-default="25"`);

	pointerAt(box, 'pointerdown', { clientX: 60, clientY: 40, metaKey: true });

	expect([xy.x, xy.y]).toEqual([-25, 170]);
});

test('a secondary button on the field moves nothing', () => {
	const { box, xy } = mountXy(offset);

	pointerAt(box, 'pointerdown', { button: 2, clientX: 200, clientY: 20 });
	pointerAt(box, 'pointermove', { clientX: 180, clientY: 40 });

	expect([xy.x, xy.y]).toEqual([0, 150]);
});

test('lostpointercapture alone ends the drag with a change', () => {
	const { parent, puck, xy } = mountXy(offset);
	const events = recordEvents(parent);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 80 });
	pointerAt(puck, 'lostpointercapture', { clientX: 80, clientY: 80 });
	expect(events).toEqual(['input', 'change']);

	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 70 });
	expect([xy.x, xy.y]).toEqual([10, 150]);
});

test('disabled mid-drag ends the drag with a change, and a later press does nothing', () => {
	const { box, parent, puck, xy } = mountXy(offset);
	const events = recordEvents(parent);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 80 });
	xy.disabled = true;
	expect(events).toEqual(['input', 'change']);

	pointerAt(box, 'pointerdown', { clientX: 200, clientY: 20 });
	expect([xy.x, xy.y]).toEqual([10, 150]);
});

test('a disabled pad ignores a Ctrl-click that would return it to its default', () => {
	const { box, parent, xy } = mountXy(`${offset} x-default="25" disabled`);
	const events = recordEvents(parent);

	pointerAt(box, 'pointerdown', { clientX: 200, clientY: 20, ctrlKey: true });

	expect(xy.x).toBe(0);
	expect(events).toEqual([]);
});

function partOf(pad: Pad, axis: 'x' | 'y'): HTMLElement {
	return requireChild(pad.parent, `[data-pzm-axis="${axis}"]`, HTMLDivElement);
}

function stopOf(part: HTMLElement): Array<null | string> {
	return [part.getAttribute('tabindex'), part.getAttribute('aria-hidden')];
}

/* eslint-disable unicorn/no-null -- an absent attribute reads `null` */
const current = ['0', null];
/* eslint-enable unicorn/no-null */
const other = ['-1', 'true'];

const stepped = 'x="60" x-step="5" y="0" y-min="-24" y-max="24" y-step="0.5"';

test('each key moves its own axis by its own step, and Home and End page x', () => {
	const pad = mountXy(stepped);
	const { parent, xy } = pad;
	const events = recordEvents(parent);
	const part = partOf(pad, 'x');

	pressKey(part, 'ArrowUp');
	expect([xy.x, xy.y]).toEqual([60, 0.5]);
	expect(events).toEqual(['input', 'change']);

	pressKey(part, 'PageUp');
	expect(xy.y).toBe(5.5);

	pressKey(part, 'ArrowRight');
	expect([xy.x, xy.y]).toEqual([65, 5.5]);

	pressKey(part, 'Home');
	expect(xy.x).toBe(15);

	pressKey(part, 'End');
	expect(xy.x).toBe(65);
});

test('a key on the other axis moves the one tab stop and the focus to its part', () => {
	const pad = mountXy(stepped);
	const [x, y] = [partOf(pad, 'x'), partOf(pad, 'y')];

	x.focus();
	pressKey(x, 'ArrowUp');
	expect([stopOf(y), stopOf(x)]).toEqual([current, other]);
	expect([document.activeElement, pad.xy.revealed]).toEqual([y, true]);

	pad.xy.blur();
	pad.xy.focus();
	expect(document.activeElement).toBe(y);

	pressKey(y, 'ArrowRight');
	expect([stopOf(x), stopOf(y)]).toEqual([current, other]);
	expect(document.activeElement).toBe(x);
});

test('each part carries its own value and range, and names its own axis first in the value text', () => {
	const pad = mountXy(`${stepped} x-label="Cutoff" y-label="Resonance"`);

	pad.xy.formatValue = (value, axis) => `${String(value)} ${axis === 'x' ? 'Hz' : 'dB'}`;

	const [x, y] = [partOf(pad, 'x'), partOf(pad, 'y')];

	expect(x.getAttribute('aria-valuetext')).toBe('Cutoff 60 Hz, Resonance 0 dB');
	expect(y.getAttribute('aria-valuetext')).toBe('Resonance 0 dB, Cutoff 60 Hz');
	expect([x.getAttribute('aria-valuenow'), y.getAttribute('aria-valuenow')]).toEqual(['60', '0']);
	expect([y.getAttribute('aria-valuemin'), y.getAttribute('aria-valuemax')]).toEqual(['-24', '24']);
});

test('Delete returns only the axis that has a default, and passes through with none', () => {
	const bare = mountXy(stepped);

	expect(pressKey(partOf(bare, 'x'), 'Delete').defaultPrevented).toBe(false);

	const pad = mountXy(`${stepped} y-default="-6"`);

	expect(pressKey(partOf(pad, 'x'), 'Delete').defaultPrevented).toBe(true);
	expect([pad.xy.x, pad.xy.y]).toEqual([60, -6]);
});

test('a key at a bound moves nothing and reports nothing', () => {
	const pad = mountXy('x="100" y="0"');
	const events = recordEvents(pad.parent);

	pressKey(partOf(pad, 'x'), 'ArrowRight');
	pressKey(partOf(pad, 'x'), 'ArrowDown');

	expect([pad.xy.x, pad.xy.y]).toEqual([100, 0]);
	expect(events).toEqual([]);
});

test('a key already taken by a listener on the host is left to it', () => {
	const pad = mountXy(stepped);

	pad.xy.addEventListener(
		'keydown',
		(event) => {
			event.preventDefault();
		},
		{ capture: true },
	);
	pressKey(partOf(pad, 'x'), 'ArrowRight');

	expect([pad.xy.x, pad.xy.revealed]).toEqual([60, false]);
});

test('a disabled XY pad takes both parts out of the tab order and ignores keys', () => {
	const pad = mountXy(`${stepped} disabled`);
	const x = partOf(pad, 'x');

	pressKey(x, 'ArrowRight');

	expect(pad.xy.x).toBe(60);
	expect([x.hasAttribute('tabindex'), partOf(pad, 'y').hasAttribute('tabindex')]).toEqual([
		false,
		false,
	]);
	expect(x.getAttribute('aria-disabled')).toBe('true');
});

test('a second pointer leaves the drag alone, and the drag still ends with change', () => {
	const { parent, puck, xy } = mountXy(offset);
	const events = recordEvents(parent);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 80 });
	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80, isPrimary: false, pointerId: 2 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 70 });
	pointerAt(puck, 'pointerup', { pointerId: 2 });
	pointerAt(puck, 'pointerup', { clientX: 80, clientY: 70 });

	expect([xy.x, xy.y]).toEqual([10, 160]);
	expect(events).toEqual(['input', 'input', 'change']);
});

test('the readout names both axes, x first, each through its own label and format', () => {
	const pad = mountXy(`${offset} readout x-label="Cutoff"`);
	const text = requireChild(pad.parent, '.pzm-xy-readout > span', HTMLSpanElement);

	pad.xy.formatValue = (value, axis) =>
		axis === 'x' ? `${String(value)} Hz` : `${String(value)}%`;
	pressKey(partOf(pad, 'x'), 'ArrowUp');
	expect(text.textContent).toBe('Cutoff 0 Hz, Y 152%');

	pointerAt(pad.puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(pad.puck, 'pointermove', { clientX: 80, clientY: 80 });
	expect(text.textContent).toBe('Cutoff 10 Hz, Y 152%');
});

test('a form reset during a drag is dropped', () => {
	const { puck, xy } = mountXy('x="20" y="30"');

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 140, clientY: 80 });
	xy.formResetCallback();

	expect([xy.x, xy.y]).toEqual([60, 30]);
});

test('a key reveals before the input it describes, and the reveal lapses with a second event', () => {
	vi.useFakeTimers();

	const pad = mountXy(stepped);
	const trace: Array<string> = [];

	for (const type of ['pzm-reveal', 'input', 'change']) {
		pad.parent.addEventListener(type, () => {
			trace.push(`${type}:${String(pad.xy.revealed)}`);
		});
	}
	pressKey(partOf(pad, 'x'), 'ArrowRight');
	expect(trace).toEqual(['pzm-reveal:true', 'input:true', 'change:true']);

	vi.advanceTimersByTime(1000);
	expect(trace.at(-1)).toBe('pzm-reveal:false');
	expect(trace).toHaveLength(4);
	vi.useRealTimers();
});

const defaults = `${offset} x-default="-10" y-default="110"`;

test('with double-press="reset", a second press on one spot jumps there, then returns both values', () => {
	const { box, parent, xy } = mountXy(`${defaults} double-press="reset"`);
	const events = recordEvents(parent);

	for (const type of ['pointerdown', 'pointerup']) {
		pointerAt(box, type, { clientX: 150, clientY: 40 });
	}
	expect([xy.x, xy.y]).toEqual([20, 170]);

	for (const type of ['pointerdown', 'pointerup']) {
		pointerAt(box, type, { clientX: 150, clientY: 40 });
	}
	expect([xy.x, xy.y]).toEqual([-10, 110]);
	expect(events).toEqual(['input', 'change', 'input', 'change']);
});

test.each([
	['10px away', `${defaults} double-press="reset"`, 160],
	['with no double-press', defaults, 150],
])('a second press %s does not reset', (_name, attributes, clientX) => {
	const { box, xy } = mountXy(attributes);

	for (const type of ['pointerdown', 'pointerup']) {
		pointerAt(box, type, { clientX: 150, clientY: 40 });
	}
	for (const type of ['pointerdown', 'pointerup']) pointerAt(box, type, { clientX, clientY: 40 });

	expect(xy.y).toBe(170);
});

test('putting the pad straight back mid-drag ends the drag with its change, and a later move moves nothing', async () => {
	const { parent, puck, xy } = mountXy(offset);
	const events = recordEvents(parent);

	pointerAt(puck, 'pointerdown', { clientX: 60, clientY: 80 });
	pointerAt(puck, 'pointermove', { clientX: 80, clientY: 80 });
	parent.append(xy);
	await Promise.resolve();
	pointerAt(puck, 'pointermove', { clientX: 100, clientY: 60 });

	expect(xy.x).toBe(10);
	expect(events).toEqual(['input', 'change']);
});

test('x-key-step sets how far an arrow moves x, and y keeps its own step', () => {
	const { box, xy } = mountXy(`${offset} x-key-step="5"`);

	pressKey(box, 'ArrowRight');
	pressKey(box, 'ArrowUp');

	expect([xy.x, xy.y]).toEqual([5, 152]);
});

test('x-spoken-step rounds what is spoken and leaves the value and the readout their precision', () => {
	const { box, xy } = mountXy(`${offset} readout x-spoken-step="10"`);
	const part = requireChild(box, '[data-pzm-axis="x"]', HTMLDivElement);

	xy.x = 13.5;
	pressKey(box, 'ArrowUp');

	expect(xy.x).toBe(13.5);
	expect(part.getAttribute('aria-valuenow')).toBe('10');
	expect(part.getAttribute('aria-valuetext')).toBe('X 10, Y 152');
	expect(box.querySelector('.pzm-xy-readout')?.textContent).toBe('X 13.5, Y 152');
});

test('a pad drawn again words both values afresh, for a formatter that reads a unit of its own', () => {
	const { box, xy } = mountXy(`${offset} readout`);
	const part = requireChild(box, '[data-pzm-axis="x"]', HTMLDivElement);
	let unit = 'Hz';

	xy.formatValue = (value) => `${String(value)} ${unit}`;
	unit = 'kHz';
	xy.y = 160;

	expect(part.getAttribute('aria-valuetext')).toBe('X 0 kHz, Y 160 kHz');
});

test('a press on the field that disables the pad as it reports ends there', () => {
	const { box, xy } = mountXy('x-max="100" y-max="100"');
	const events = recordEvents(xy);

	xy.addEventListener('input', () => {
		xy.disabled = true;
	});
	pointerAt(box, 'pointerdown', { clientX: 110, clientY: 60 });
	pointerAt(box, 'pointermove', { clientX: 160, clientY: 60 });
	pointerAt(box, 'pointerup', { clientX: 160, clientY: 60 });

	expect([xy.x, xy.y, xy.dragging]).toEqual([50, 50, false]);
	expect(events).toEqual(['input', 'change']);
});
