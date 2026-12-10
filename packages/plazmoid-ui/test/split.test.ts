import { afterEach, assert, expect, test, vi } from 'vitest';

import type { PzmSlider } from '#elements/slider.ts';
import type { PzmSplit } from '#elements/split.ts';
import type { PzmValueElement } from '#elements/value-element.ts';

import '#define/dial.ts';
import '#define/number.ts';
import '#define/slider.ts';
import '#define/split.ts';

import { nextTask, pointerAt, pressKey } from './helpers.ts';

afterEach(() => {
	document.body.replaceChildren();
});

async function mountSplit(
	attributes: string,
	children: string,
): Promise<{ members: Array<PzmValueElement>; split: PzmSplit }> {
	document.body.innerHTML = `<pzm-split ${attributes}>${children}</pzm-split>`;
	await nextTask();

	const split = document.querySelector('pzm-split');
	assert(split, 'The split did not render');

	const members = [...split.querySelectorAll<PzmValueElement>('pzm-dial, pzm-number, pzm-slider')];

	return { members, split };
}

function sliders(...values: Array<number | string>): string {
	return values
		.map((value) =>
			typeof value === 'number' ? `<pzm-slider value="${String(value)}"></pzm-slider>` : value,
		)
		.join('');
}

function valuesOf(members: Array<PzmValueElement>): Array<number> {
	return members.map((member) => member.value);
}

function capOf(slider: PzmValueElement): HTMLElement {
	const control = slider.querySelector<HTMLElement>('.pzm-slider');
	const cap = slider.querySelector<HTMLElement>('.pzm-slider-cap');
	assert(control && cap, 'The slider did not render');

	vi.spyOn(control, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 220, 40));
	vi.spyOn(cap, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 20, 40));

	return cap;
}

function xAt(value: number): number {
	return 10 + value * 2;
}

async function drag(slider: PzmValueElement, toValues: Array<number>): Promise<void> {
	const cap = capOf(slider);

	pointerAt(cap, 'pointerdown', { clientX: xAt(slider.value) });
	for (const value of toValues) {
		pointerAt(cap, 'pointermove', { clientX: xAt(value) });
		await Promise.resolve();
	}
	pointerAt(cap, 'pointerup', { clientX: xAt(toValues.at(-1) ?? slider.value) });
	await Promise.resolve();
}

function recordTargets(target: EventTarget, members: Array<PzmValueElement>): Array<string> {
	const events: Array<string> = [];

	for (const type of ['input', 'change']) {
		target.addEventListener(type, (event) => {
			events.push(`${type} ${String(members.indexOf(event.target as PzmValueElement))}`);
		});
	}

	return events;
}

test('a drag on one member moves the others by their share, and each fires on the host', async () => {
	const { members, split } = await mountSplit('', sliders(50, 30, 20));
	const events = recordTargets(split, members);
	const [first] = members;
	assert(first, 'No member');

	await drag(first, [70]);

	expect(valuesOf(members)).toEqual([70, 18, 12]);
	expect(events).toEqual(['input 0', 'input 1', 'input 2', 'change 0', 'change 1', 'change 2']);
});

test('a drag out and back before release restores the siblings and fires no change', async () => {
	const { members, split } = await mountSplit('', sliders(50, 30, 20));
	const events = recordTargets(split, members);
	const [first] = members;
	assert(first, 'No member');

	await drag(first, [100, 50]);

	expect(valuesOf(members)).toEqual([50, 30, 20]);
	expect(events.filter((event) => event.startsWith('change'))).toEqual([]);
});

test('a locked member holds its value, stops the mover, and cannot be dragged itself', async () => {
	const { members } = await mountSplit(
		'',
		sliders(50, '<pzm-slider data-pzm-locked value="30"></pzm-slider>', 20),
	);
	const [first, second] = members;
	assert(first && second, 'No member');

	await drag(first, [100]);
	expect(valuesOf(members)).toEqual([70, 30, 0]);

	await drag(second, [60]);
	expect(valuesOf(members)).toEqual([70, 30, 0]);
});

test('a disabled member is locked as a marked one is', async () => {
	const { members } = await mountSplit(
		'',
		sliders(50, '<pzm-slider disabled value="30"></pzm-slider>', 20),
	);
	const [first] = members;
	assert(first, 'No member');

	await drag(first, [100]);

	expect(valuesOf(members)).toEqual([70, 30, 0]);
});

test('a disabled split holds every member against a gesture, still takes a written value, and frees them when enabled', async () => {
	const { members, split } = await mountSplit('disabled', sliders(50, 30, 20));
	const [first, second] = members;
	assert(first && second, 'No member');

	const events = recordTargets(split, members);

	await drag(first, [100]);
	await drag(second, [60]);
	pressKey(capOf(first).parentElement ?? first, 'ArrowRight');
	await nextTask();
	expect(valuesOf(members)).toEqual([50, 30, 20]);
	expect(events).toEqual([]);

	second.value = 40;
	await nextTask();
	expect(valuesOf(members)).toEqual([43, 40, 17]);

	await drag(second, [60]);
	expect(valuesOf(members)).toEqual([43, 40, 17]);

	split.disabled = false;
	await drag(first, [63]);
	expect(valuesOf(members)).toEqual([63, 26, 11]);
});

test('a drag past what the siblings can give turns back at once, as it does from the end', async () => {
	const { members } = await mountSplit(
		'',
		sliders(50, '<pzm-slider data-pzm-locked value="30"></pzm-slider>', 20),
	);
	const [first] = members;
	assert(first, 'No member');

	await drag(first, [100, 90]);

	expect(valuesOf(members)).toEqual([60, 30, 10]);
});

test.each([
	[70, [68, 29, 3]],
	[20, [36, 29, 35]],
])(
	"a drag to %d past a limit off the mover's grid stops on the last step inside it",
	async (to, expected) => {
		const { members } = await mountSplit(
			'',
			sliders(
				'<pzm-slider step="4" value="48"></pzm-slider>',
				'<pzm-slider data-pzm-locked value="29"></pzm-slider>',
				'<pzm-slider max="38" value="23"></pzm-slider>',
			),
		);
		const [first] = members;
		assert(first, 'No member');

		await drag(first, [to]);

		expect(valuesOf(members)).toEqual(expected);
	},
);

test('a script write on a locked member lands, the others make room, and it stays locked', async () => {
	const { members } = await mountSplit(
		'',
		sliders(50, '<pzm-slider data-pzm-locked value="30"></pzm-slider>', 20),
	);
	const [first, second] = members;
	assert(first && second, 'No member');

	second.value = 40;
	await nextTask();
	expect(valuesOf(members)).toEqual([43, 40, 17]);

	await drag(second, [60]);
	expect(valuesOf(members)).toEqual([43, 40, 17]);

	await drag(second, [60]);
	expect(second.value).toBe(40);

	await drag(first, [100]);
	expect(valuesOf(members)).toEqual([60, 40, 0]);
});

test('a member unlocked again moves on the next drag', async () => {
	const { members } = await mountSplit(
		'',
		sliders(50, '<pzm-slider data-pzm-locked value="30"></pzm-slider>', 20),
	);
	const [, second] = members;
	assert(second, 'No member');

	delete second.dataset.pzmLocked;
	await nextTask();
	await drag(second, [40]);

	expect(valuesOf(members)).toEqual([43, 40, 17]);
});

test('a dial, a slider and a number box hold the total together', async () => {
	const { members } = await mountSplit(
		'',
		'<pzm-dial value="50"></pzm-dial><pzm-slider value="30"></pzm-slider><pzm-number value="20"></pzm-number>',
	);
	const [dial] = members;
	const control = dial?.querySelector<HTMLElement>('.pzm-dial');
	assert(control, 'No dial');

	pressKey(control, 'PageUp');

	expect(valuesOf(members)).toEqual([60, 24, 16]);
});

test('a member added later keeps its value and the others make room', async () => {
	const { split } = await mountSplit('', sliders(60, 40));

	split.insertAdjacentHTML('beforeend', sliders(20));
	await nextTask();

	expect(valuesOf([...split.querySelectorAll<PzmSlider>('pzm-slider')])).toEqual([48, 32, 20]);
});

test('mode set after upgrade chooses which sibling gives', async () => {
	const { members, split } = await mountSplit('', sliders(50, 30, 20));
	const [first] = members;
	assert(first, 'No member');

	split.mode = 'cascade';
	await drag(first, [70]);

	expect(valuesOf(members)).toEqual([70, 10, 20]);
});

test('a property write moves the siblings and fires no change', async () => {
	const { members, split } = await mountSplit('', sliders(50, 30, 20));
	const events = recordTargets(split, members);
	const [first] = members;
	assert(first, 'No member');

	first.value = 80;
	await Promise.resolve();

	expect(valuesOf(members)).toEqual([80, 12, 8]);
	expect(events).toEqual(['input 1', 'input 2']);
});

test('a total spreads at bind, and with none the members stay put', async () => {
	const spread = await mountSplit('mode="equal" total="90"', sliders(10, 20, 30));

	expect(valuesOf(spread.members)).toEqual([20, 30, 40]);

	const kept = await mountSplit('mode="equal"', sliders(10, 20, 30));

	expect(valuesOf(kept.members)).toEqual([10, 20, 30]);
});

test('a total set after bind spreads the members to it, and a drag then holds it', async () => {
	const { members, split } = await mountSplit('', sliders(50, 30, 20));
	const [first] = members;
	assert(first, 'No member');

	split.total = 50;
	expect(valuesOf(members)).toEqual([25, 15, 10]);

	await drag(first, [35]);
	expect(valuesOf(members)).toEqual([35, 9, 6]);
});

test('a split taken off the page lifts every limit', async () => {
	const { members, split } = await mountSplit(
		'',
		sliders(50, '<pzm-slider data-pzm-locked value="30"></pzm-slider>', 20),
	);
	const [first] = members;
	assert(first, 'No member');

	split.remove();
	document.body.append(...members);
	await nextTask();
	await drag(first, [100]);

	expect(first.value).toBe(100);
});

test('a nested split keeps its own members', async () => {
	const { split } = await mountSplit(
		'',
		`${sliders(50, 50)}<pzm-split>${sliders(30, 70)}</pzm-split>`,
	);
	const [outerFirst, , innerFirst] = [...split.querySelectorAll<PzmSlider>('pzm-slider')];
	assert(outerFirst && innerFirst, 'No member');

	await drag(outerFirst, [60]);
	await drag(innerFirst, [40]);

	expect(valuesOf([...split.querySelectorAll<PzmSlider>('pzm-slider')])).toEqual([60, 40, 40, 60]);
});

test('a fine mover among coarse siblings is held to what they can absorb, mid-drag too', async () => {
	const coarse = '<pzm-slider step="5" value="25"></pzm-slider>';
	const { members } = await mountSplit('', sliders(50, coarse, coarse));
	const [first] = members;
	assert(first, 'No member');

	const cap = capOf(first);

	pointerAt(cap, 'pointerdown', { clientX: xAt(50) });
	pointerAt(cap, 'pointermove', { clientX: xAt(52) });
	await Promise.resolve();
	expect(valuesOf(members)).toEqual([50, 25, 25]);

	pointerAt(cap, 'pointermove', { clientX: xAt(53) });
	await Promise.resolve();
	expect(valuesOf(members)).toEqual([55, 25, 20]);

	pointerAt(cap, 'pointermove', { clientX: xAt(56) });
	await Promise.resolve();
	expect(valuesOf(members)).toEqual([55, 25, 20]);

	pointerAt(cap, 'pointermove', { clientX: xAt(58) });
	pointerAt(cap, 'pointerup', { clientX: xAt(58) });
	await Promise.resolve();
	expect(valuesOf(members)).toEqual([60, 20, 20]);
});

test('a write the siblings cannot absorb on their own steps is turned back, and the total holds', async () => {
	const { members } = await mountSplit(
		'',
		sliders(
			'<pzm-slider max="6" value="2"></pzm-slider>',
			'<pzm-slider max="6" step="2" value="6"></pzm-slider>',
			'<pzm-slider max="6" step="3" value="0"></pzm-slider>',
		),
	);
	const [first] = members;
	assert(first, 'No member');

	first.value = 0;
	await nextTask();
	expect(valuesOf(members)).toEqual([2, 6, 0]);
});

test('an arrow on a fine mover among coarse siblings steps to the next value they can absorb', async () => {
	const coarse = '<pzm-slider step="5" value="25"></pzm-slider>';
	const { members, split } = await mountSplit('', sliders(50, coarse, coarse));
	const control = members[0]?.querySelector<HTMLElement>('.pzm-slider');
	assert(control, 'No slider');

	const events = recordTargets(split, members);

	pressKey(control, 'ArrowRight');
	await Promise.resolve();
	expect(valuesOf(members)).toEqual([55, 25, 20]);
	expect(events).toEqual(['input 0', 'input 2', 'change 0', 'change 2']);

	pressKey(control, 'ArrowLeft');
	await Promise.resolve();
	expect(valuesOf(members)).toEqual([50, 30, 20]);
});

test('a typed value that lands back where the mover was fires nothing', async () => {
	const coarse = '<pzm-slider step="5" value="25"></pzm-slider>';
	const { members, split } = await mountSplit('', sliders(50, coarse, coarse));
	const control = members[0]?.querySelector<HTMLElement>('.pzm-slider');
	const entry = control?.querySelector('input');
	assert(control && entry, 'No slider');

	const events = recordTargets(split, members);

	pressKey(control, 'Enter');
	entry.value = '51';
	entry.dispatchEvent(
		new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }),
	);
	await Promise.resolve();

	expect(valuesOf(members)).toEqual([50, 25, 25]);
	expect(events).toEqual([]);
});

test('a total the members cannot reach saturates and warns once', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();
	const capped = '<pzm-slider max="20" value="10"></pzm-slider>';
	const { members, split } = await mountSplit('mode="equal" total="100"', sliders(capped, capped));

	expect(valuesOf(members)).toEqual([20, 20]);

	split.mode = 'cascade';
	split.mode = 'equal';

	// The development style check warns once per module, in whichever test first mounts a slider
	const reachWarnings = warn.mock.calls.filter(([message]) =>
		String(message).startsWith('<pzm-split>'),
	);

	expect(reachWarnings).toHaveLength(1);
});
