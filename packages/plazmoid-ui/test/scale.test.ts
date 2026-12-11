import { assert, expect, test, vi } from 'vitest';

import '#define/dial.ts';
import '#define/slider.ts';

import { nextTask } from './helpers.ts';

async function mount(markup: string): Promise<HTMLElement> {
	document.body.innerHTML = markup;
	await nextTask();

	const host = document.body.firstElementChild;
	assert.instanceOf(host, HTMLElement, 'Nothing rendered');

	return host;
}

function scaleProportions(host: HTMLElement): Array<number> {
	return [
		...host.querySelectorAll<HTMLElement>(
			':scope > * > :is(.pzm-dial-scale, .pzm-slider-scale) > *',
		),
	].map((mark) => Number(mark.style.getPropertyValue('--_pzm-scale-at')));
}

test('a label sits where the taper puts its value', async () => {
	const skewed = await mount(
		'<pzm-dial max="2000" midpoint="200"><span data-pzm-value="200">200</span></pzm-dial>',
	);

	expect(scaleProportions(skewed)).toEqual([0.5]);

	const log = await mount(
		'<pzm-dial min="20" max="20000" taper="log"><span data-pzm-value="632.4555">632</span></pzm-dial>',
	);

	expect(scaleProportions(log)[0]).toBeCloseTo(0.5, 5);
});

test('labels on a list of positions sit by position, interpolated between two', async () => {
	const dial = await mount(
		'<pzm-dial positions="1 2 4 8 16"><span data-pzm-value="4"></span><span data-pzm-value="3"></span></pzm-dial>',
	);

	expect(scaleProportions(dial)).toEqual([0.5, 0.375]);
});

test('a range change moves the labels already drawn', async () => {
	const dial = await mount('<pzm-dial max="10"><span data-pzm-value="5">5</span></pzm-dial>');

	dial.setAttribute('max', '20');

	expect(scaleProportions(dial)).toEqual([0.25]);
});

test('a label appended, edited or removed later is mirrored, and the dial makes room for its scale only while it has one', async () => {
	const dial = await mount('<pzm-dial min="-10" max="10"></pzm-dial>');
	const label = document.createElement('span');

	label.dataset.pzmValue = '5';
	label.textContent = '+5';
	dial.append(label);
	await nextTask();

	expect(scaleProportions(dial)).toEqual([0.75]);
	expect(dial.querySelector('.pzm-dial')?.hasAttribute('data-scale')).toBe(true);

	label.textContent = 'Five';
	await nextTask();

	expect(dial.querySelector('.pzm-dial-scale')?.textContent).toBe('Five');

	label.remove();
	await nextTask();

	expect(scaleProportions(dial)).toEqual([]);
	expect(dial.querySelector('.pzm-dial')?.hasAttribute('data-scale')).toBe(false);
});

test('only children with a value are taken into the scale; the rest still render', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();
	const dial = await mount(
		'<pzm-dial><span data-pzm-value="0">0</span><span data-pzm-value="">blank</span><em>beside</em></pzm-dial>',
	);
	const assigned = dial.shadowRoot?.querySelector('slot')?.assignedNodes() ?? [];

	expect(assigned.map((node) => node.nodeName)).toEqual(['EM', 'DIV']);
	expect(scaleProportions(dial)).toEqual([0]);
	// The warning is once per class in a worker shared with other files, so this checks only what it says
	for (const call of warn.mock.calls) {
		expect(call).toEqual([expect.stringContaining('the <em> inside it is unsupported')]);
	}
});

test('a mark with nothing to print is a tick, and one holding an icon is a label', async () => {
	const dial = await mount(
		'<pzm-dial max="2"><span data-pzm-value="0"></span><span data-pzm-value="1">  </span><span data-pzm-value="2"><svg></svg></span></pzm-dial>',
	);
	const kinds = [...(dial.querySelector('.pzm-dial-scale')?.children ?? [])].map(
		(mark) => mark.className,
	);

	expect(kinds).toEqual(['pzm-scale-tick', 'pzm-scale-tick', 'pzm-scale-label']);
});

test('a slider sets its labels along the travel by the same taper', async () => {
	const slider = await mount(
		'<pzm-slider min="-60" max="10" midpoint="-12" orientation="vertical"><span data-pzm-value="-12">−12</span><span data-pzm-value="10">+10</span></pzm-slider>',
	);

	expect(scaleProportions(slider)).toEqual([0.5, 1]);
});
