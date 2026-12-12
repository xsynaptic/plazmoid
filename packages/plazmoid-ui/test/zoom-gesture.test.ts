import { afterEach, describe, expect, test } from 'vitest';

import {
	bindZoom,
	bindZoomKeys,
	pinchFactor,
	settleZoom,
	steppedZoom,
	wheelFactor,
	zoomKeyFactor,
} from '#lib/zoom-gesture.ts';

import { pointerAt, pressKey, touchAt, wheelAt } from './helpers.ts';

afterEach(() => {
	document.body.replaceChildren();
});

test('a wheel up by 10px zooms in by a tenth, and a line is 16px', () => {
	expect(wheelFactor(-10, 0)).toBeCloseTo(Math.exp(0.1), 12);
	expect(wheelFactor(-1, 1)).toBeCloseTo(Math.exp(0.16), 12);
});

test('a wheel notch is capped either way, and a key press undoes one', () => {
	expect(wheelFactor(120, 0)).toBeCloseTo(Math.exp(-0.25), 12);
	expect(wheelFactor(-3, 1)).toBeCloseTo(Math.exp(0.25), 12);
	expect(wheelFactor(120, 0) * zoomKeyFactor).toBeCloseTo(1, 12);
});

test('a pinch follows the ratio of the spans, whichever finger is on the left', () => {
	expect(pinchFactor(100, 150)).toBeCloseTo(1.5, 12);
	expect(pinchFactor(-100, 50)).toBeCloseTo(0.5, 12);
});

test('a span under 16px counts as 16px at either end of a pinch', () => {
	expect(pinchFactor(4, 64)).toBe(4);
	expect(pinchFactor(64, -2)).toBe(0.25);
});

describe('a step of the zoom', () => {
	const levels = [20, 45, 70, 105];
	const bounds: [number, number] = [20, 105];

	test.each([
		[45, 1, 70],
		[70, -1, 45],
		[89.88, 1, 105],
		[89.88, -1, 70],
		[20, 2, 70],
		[105, -2, 45],
		[45, 9, 105],
		[45, -9, 20],
		[300, -1, 105],
		[10, 1, 20],
	])('%d by %d is %d, the next level past it or the last one there', (zoom, steps, expected) => {
		expect(steppedZoom(zoom, steps, { bounds, levels })).toBe(expected);
	});

	test.each([
		[105, 1],
		[20, -1],
		[300, 1],
		[10, -1],
		[60, 0],
	])('%d by %d goes nowhere, rather than back the other way', (zoom, steps) => {
		expect(steppedZoom(zoom, steps, { bounds, levels })).toBeUndefined();
	});

	test('leaves a level with more than two places, however the zoom there was written', () => {
		const long = { bounds: [20, 66.666] as [number, number], levels: [20, 33.333, 66.666] };

		for (const zoom of [33.33, 33.333]) {
			expect(steppedZoom(zoom, 1, long)).toBe(66.67);
			expect(steppedZoom(zoom, -1, long)).toBe(20);
		}
		expect(steppedZoom(66.666, 1, long)).toBeUndefined();
	});

	test('without levels is a wheel notch each, either way, and stops at the bounds', () => {
		expect(steppedZoom(60, 1, { bounds })).toBe(77.04);
		expect(steppedZoom(60, -2, { bounds })).toBe(36.39);
		expect(steppedZoom(100, 1, { bounds })).toBe(105);
		expect(steppedZoom(300, 1, { bounds })).toBeUndefined();
	});
});

test('a zoom settles inside its bounds, to two places', () => {
	expect(settleZoom(89.876, [20, 280])).toBe(89.88);
	expect(settleZoom(12, [20, 280])).toBe(20);
	expect(settleZoom(300, [20, 280])).toBe(280);
});

function mountZoom(isZoomable = true): {
	claims: () => number;
	control: HTMLElement;
	controller: AbortController;
	gesture: ReturnType<typeof bindZoom>;
	state: { isDisabled: boolean; isWheelZoom: boolean; isZoomable: boolean };
	steps: Array<number>;
	zooms: Array<number>;
} {
	const control = document.createElement('div');
	const controller = new AbortController();
	const state = { isDisabled: false, isWheelZoom: false, isZoomable };
	const steps: Array<number> = [];
	const zooms: Array<number> = [];
	let claims = 0;

	document.body.replaceChildren(control);

	const target = {
		claim: () => {
			claims += 1;
		},
		isDisabled: () => state.isDisabled,
		isWheelZoom: () => state.isWheelZoom,
		isZoomable: () => state.isZoomable,
		stepZoom: (count: number) => {
			steps.push(count);
		},
		zoom: () => zooms.at(-1) ?? 60,
		zoomTo: (zoom: number) => {
			zooms.push(zoom);
		},
	};
	const gesture = bindZoom(control, target, controller.signal);

	bindZoomKeys(control, target, controller.signal);

	return { claims: () => claims, control, controller, gesture, state, steps, zooms };
}

function gestureAt(control: HTMLElement, type: string, scale: number): Event {
	const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale });

	control.dispatchEvent(event);

	return event;
}

test('a wheel zooms only with Ctrl or Meta held, and a plain one is left to the page', () => {
	const { control, zooms } = mountZoom();

	expect(wheelAt(control, { deltaY: -10 }).defaultPrevented).toBe(false);
	expect(zooms).toEqual([]);

	expect(wheelAt(control, { ctrlKey: true, deltaY: -10 }).defaultPrevented).toBe(true);
	wheelAt(control, { deltaY: 10, metaKey: true });
	expect(zooms[0]).toBeCloseTo(60 * Math.exp(0.1), 9);
	expect(zooms[1]).toBeCloseTo(60, 9);
});

test('with wheel zoom a plain wheel zooms too, and one moving mostly sideways is left to the page', () => {
	const { control, state, zooms } = mountZoom();

	state.isWheelZoom = true;
	expect(wheelAt(control, { deltaX: 2, deltaY: -10 }).defaultPrevented).toBe(true);
	expect(zooms[0]).toBeCloseTo(60 * Math.exp(0.1), 9);

	expect(wheelAt(control, { deltaX: 30, deltaY: 10 }).defaultPrevented).toBe(false);
	expect(wheelAt(control, { deltaX: 0, deltaY: 0 }).defaultPrevented).toBe(false);
	expect(zooms).toHaveLength(1);
});

test('the wheel is heard only while zooming is on, as of the last sync, and never once disabled; after an abort no key or Safari gesture is either', () => {
	const { control, controller, gesture, state, zooms } = mountZoom(false);
	const isWheelTaken = (): boolean =>
		wheelAt(control, { ctrlKey: true, deltaY: -10 }).defaultPrevented;

	expect(isWheelTaken()).toBe(false);

	state.isZoomable = true;
	gesture.sync();
	expect(isWheelTaken()).toBe(true);

	state.isDisabled = true;
	expect(isWheelTaken()).toBe(false);

	state.isDisabled = false;
	controller.abort();
	expect(isWheelTaken()).toBe(false);

	gesture.sync();
	expect(isWheelTaken()).toBe(false);
	expect(gestureAt(control, 'gesturechange', 2).defaultPrevented).toBe(false);
	expect(pressKey(control, '+').defaultPrevented).toBe(false);
	expect(zooms).toHaveLength(1);
});

test('a Safari gesture scales the zoom it started at, is cancelled, and gives way to a touch', () => {
	const { control, zooms } = mountZoom();

	gestureAt(control, 'gesturestart', 1);
	expect(gestureAt(control, 'gesturechange', 1.5).defaultPrevented).toBe(true);
	gestureAt(control, 'gesturechange', 2);
	gestureAt(control, 'gesturestart', 1);
	gestureAt(control, 'gesturechange', 0.5);
	expect(zooms).toEqual([90, 120, 60]);

	touchAt(control, 'pointerdown', [1, 100]);
	expect(gestureAt(control, 'gesturechange', 3).defaultPrevented).toBe(false);
	expect(zooms).toHaveLength(3);
});

test('a mouse moving over the control leaves a Safari gesture free to zoom', () => {
	const { control, zooms } = mountZoom();

	pointerAt(control, 'pointermove', { clientX: 100, pointerType: 'mouse' });
	gestureAt(control, 'gesturestart', 1);
	gestureAt(control, 'gesturechange', 1.5);

	expect(zooms).toEqual([90]);
});

test('+, - and = step in and out; a modifier, another key or target, or zooming off leaves the key alone', () => {
	const { control, state, steps } = mountZoom();
	const child = document.createElement('input');

	control.append(child);

	expect(pressKey(control, '+').defaultPrevented).toBe(true);
	pressKey(control, '-');
	pressKey(control, '=');
	expect(steps).toEqual([1, -1, 1]);

	for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
		const event = new KeyboardEvent('keydown', {
			bubbles: true,
			cancelable: true,
			key: '+',
			[modifier]: true,
		});

		control.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
	}
	expect(pressKey(child, '+').defaultPrevented).toBe(false);
	expect(pressKey(control, 'Tab').defaultPrevented).toBe(false);

	state.isZoomable = false;
	expect(pressKey(control, '+').defaultPrevented).toBe(false);
	expect(steps).toHaveLength(3);
});

test('a second finger claims the gesture once, and the pinch follows either finger from where they are', () => {
	const { claims, control, gesture, zooms } = mountZoom();

	touchAt(control, 'pointerdown', [1, 200]);
	touchAt(control, 'pointermove', [1, 140]);
	expect([claims(), gesture.isPinching()]).toEqual([0, false]);

	touchAt(control, 'pointerdown', [2, 240]);
	expect([claims(), gesture.isPinching()]).toEqual([1, true]);

	touchAt(control, 'pointermove', [2, 290]);
	touchAt(control, 'pointermove', [1, 215]);
	expect(zooms).toEqual([90, 45]);
});

test('a third finger joins no pinch: it claims nothing, its moves zoom nothing and its lift ends nothing', () => {
	const { claims, control, gesture, zooms } = mountZoom();

	touchAt(control, 'pointerdown', [1, 200]);
	touchAt(control, 'pointerdown', [2, 300]);
	touchAt(control, 'pointerdown', [3, 400]);
	touchAt(control, 'pointermove', [3, 900]);
	expect([claims(), gesture.isPinching()]).toEqual([1, true]);
	expect(zooms).toEqual([]);

	touchAt(control, 'pointerup', [3, 900]);
	touchAt(control, 'pointermove', [2, 350]);
	expect(zooms).toEqual([90]);
});

test('a pinch that lost a finger is spent until every finger lifts', () => {
	const { claims, control, gesture, zooms } = mountZoom();

	touchAt(control, 'pointerdown', [1, 200]);
	touchAt(control, 'pointerdown', [2, 300]);
	touchAt(control, 'pointercancel', [2, 300]);
	touchAt(control, 'pointermove', [1, 80]);
	touchAt(control, 'pointerdown', [3, 300]);
	touchAt(control, 'pointermove', [3, 180]);
	expect([claims(), gesture.isPinching()]).toEqual([1, true]);
	expect(zooms).toEqual([]);

	touchAt(control, 'pointerup', [3, 180]);
	expect(gesture.isPinching()).toBe(true);

	touchAt(control, 'pointerup', [1, 80]);
	expect(gesture.isPinching()).toBe(false);
});

test('a mouse, a disabled control and zooming off each leave a second pointer alone', () => {
	const { claims, control, gesture, state } = mountZoom();
	const twoDown = (pointerType: string): void => {
		for (const pointerId of [1, 2]) {
			pointerAt(control, 'pointerdown', { clientX: pointerId * 100, pointerId, pointerType });
		}
		for (const pointerId of [1, 2]) pointerAt(control, 'pointerup', { pointerId, pointerType });
	};

	twoDown('mouse');
	state.isDisabled = true;
	twoDown('touch');
	state.isDisabled = false;
	state.isZoomable = false;
	twoDown('touch');
	expect([claims(), gesture.isPinching()]).toEqual([0, false]);

	state.isZoomable = true;
	twoDown('touch');
	expect(claims()).toBe(1);
});

test('aborting the signal takes every pinch listener off, so neither a held pinch nor a new one moves', () => {
	const pinched = mountZoom();

	touchAt(pinched.control, 'pointerdown', [1, 200]);
	touchAt(pinched.control, 'pointerdown', [2, 300]);
	pinched.controller.abort();
	touchAt(pinched.control, 'pointermove', [2, 400]);
	touchAt(pinched.control, 'pointerup', [1, 200]);
	touchAt(pinched.control, 'pointerup', [2, 400]);
	expect([pinched.zooms, pinched.gesture.isPinching()]).toEqual([[], true]);

	const fresh = mountZoom();

	touchAt(fresh.control, 'pointerdown', [1, 200]);
	fresh.controller.abort();
	touchAt(fresh.control, 'pointerdown', [2, 300]);
	expect([fresh.claims(), fresh.gesture.isPinching()]).toEqual([0, false]);
});
