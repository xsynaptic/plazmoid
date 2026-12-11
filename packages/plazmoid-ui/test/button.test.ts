import { assert, expect, test } from 'vitest';

import type { PzmButton } from '#elements/button.ts';

import '#define/button.ts';

import { mountControl, nextTask } from './helpers.ts';

function mountButton(attributes: string): { button: HTMLButtonElement; host: PzmButton } {
	const { control, host } = mountControl(
		'pzm-button',
		attributes,
		'<svg data-icon="parsed"></svg>',
	);
	assert.instanceOf(control, HTMLButtonElement, 'The control has no native button');

	return { button: control, host };
}

test('parsed children and a child appended later are copied into the cap, and only the button renders', async () => {
	const { button, host } = mountButton('');
	const late = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

	late.dataset.icon = 'late';
	host.append(late);
	await nextTask();

	const cap = host.querySelector('.pzm-button-cap');
	const icons = [...(cap?.querySelectorAll<SVGElement>('[data-icon]') ?? [])];

	expect(icons.map((icon) => icon.dataset.icon)).toEqual(['parsed', 'late']);
	expect(host.querySelector(':scope > [data-icon="parsed"]')).not.toBeNull();
	expect(host.shadowRoot?.querySelector('slot')?.assignedNodes()).toEqual([button]);
});

test('editing a child on the host re-copies it into the cap', async () => {
	const { host } = mountButton('');
	const label = document.createTextNode('Play');

	host.append(label);
	await nextTask();
	label.data = 'Pause';
	await nextTask();

	expect(host.querySelector('.pzm-button-cap')?.textContent).toBe('Pause');
});

test('replacing the children swaps the icon and keeps the button', async () => {
	const { host } = mountButton('');

	host.textContent = 'Solo';
	await nextTask();

	const cap = host.querySelector('.pzm-button-cap');

	expect(host.querySelector(':scope > .pzm-button')).not.toBeNull();
	expect(cap?.textContent).toBe('Solo');
	expect(host.querySelector('[data-icon="parsed"]')).toBeNull();
});

test('a latching button latches on each press and reports it as change', () => {
	const { button, host } = mountButton('latching');
	let changes = 0;

	document.body.addEventListener('change', () => (changes += 1));

	button.click();
	expect(host.pressed).toBe(true);
	expect(button.getAttribute('aria-pressed')).toBe('true');

	button.click();
	expect(host.pressed).toBe(false);
	expect(button.getAttribute('aria-pressed')).toBe('false');
	expect(changes).toBe(2);
});

test('a plain button neither latches nor reports change', () => {
	const { button, host } = mountButton('');
	let changes = 0;

	host.addEventListener('change', () => (changes += 1));
	button.click();

	expect(host.pressed).toBe(false);
	expect(button.hasAttribute('aria-pressed')).toBe(false);
	expect(changes).toBe(0);
});

test('the host names the native button, and disabled disables it', () => {
	const { button, host } = mountButton('disabled latching aria-label="first"');

	expect(button.getAttribute('aria-label')).toBe('first');
	expect(button.disabled).toBe(true);

	host.disabled = false;
	expect(button.disabled).toBe(false);
});

function holdTrace(host: PzmButton, listener: EventTarget = document.body): Array<boolean> {
	const trace: Array<boolean> = [];

	listener.addEventListener('change', () => {
		trace.push(host.pressed);
	});

	return trace;
}

function pointerOn(button: HTMLButtonElement, type: string, pointerId = 1): void {
	button.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId }));
}

function keyOn(button: HTMLButtonElement, type: string, init: KeyboardEventInit): void {
	button.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }));
}

test.each(['pointerup', 'pointercancel', 'lostpointercapture'])(
	'a momentary button is pressed from pointerdown until %s, with a change at each edge',
	(release) => {
		const { button, host } = mountButton('momentary');
		const trace = holdTrace(host);

		pointerOn(button, 'pointerdown');
		expect(host.pressed).toBe(true);

		pointerOn(button, release);
		expect(host.pressed).toBe(false);
		expect(trace).toEqual([true, false]);
		expect(button.hasAttribute('aria-pressed')).toBe(false);
	},
);

test.each([' ', 'Enter'])(
	'a momentary button is held by "%s" until its keyup, ignoring repeats',
	(name) => {
		const { button, host } = mountButton('momentary');
		const trace = holdTrace(host);

		keyOn(button, 'keydown', { key: name });
		keyOn(button, 'keydown', { key: name, repeat: true });
		keyOn(button, 'keydown', { key: name, repeat: true });
		keyOn(button, 'keyup', { key: name === ' ' ? 'Enter' : ' ' });
		expect(host.pressed).toBe(true);

		keyOn(button, 'keyup', { key: name });
		expect(host.pressed).toBe(false);
		expect(trace).toEqual([true, false]);
	},
);

test('a key a parent prevented in capture does not hold a momentary button', () => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host);

	document.body.addEventListener(
		'keydown',
		(event) => {
			event.preventDefault();
		},
		{ capture: true, once: true },
	);
	keyOn(button, 'keydown', { cancelable: true, key: ' ' });
	keyOn(button, 'keyup', { key: ' ' });

	expect(host.pressed).toBe(false);
	expect(trace).toEqual([]);
});

test('a momentary button ignores another pointer while held and its click after release', () => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host);

	pointerOn(button, 'pointerdown', 1);
	pointerOn(button, 'pointerdown', 2);
	pointerOn(button, 'pointerup', 2);
	expect(host.pressed).toBe(true);

	pointerOn(button, 'pointerup', 1);
	button.click();
	expect(trace).toEqual([true, false]);
});

test('two momentary buttons hold at once, and focus moving to the second keeps the first down', () => {
	document.body.innerHTML =
		'<pzm-button momentary></pzm-button><pzm-button momentary></pzm-button>';

	const [first, second] = document.querySelectorAll('pzm-button');
	const firstButton = first?.querySelector('button');
	const secondButton = second?.querySelector('button');
	assert(first && second && firstButton && secondButton, 'The buttons did not render');

	firstButton.focus();
	pointerOn(firstButton, 'pointerdown', 1);
	secondButton.focus();
	pointerOn(secondButton, 'pointerdown', 2);

	expect(first.pressed).toBe(true);
	expect(second.pressed).toBe(true);
});

test('blur releases a momentary button held from the keyboard', () => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host);

	button.focus();
	keyOn(button, 'keydown', { key: ' ' });
	button.blur();

	expect(host.pressed).toBe(false);
	expect(trace).toEqual([true, false]);
});

test('disconnecting releases a held momentary button', async () => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host, host);

	pointerOn(button, 'pointerdown');
	host.remove();
	await Promise.resolve();

	expect(host.pressed).toBe(false);
	expect(trace).toEqual([true, false]);
});

test('disabled releases a held momentary button and ignores the next press', () => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host);

	pointerOn(button, 'pointerdown');
	host.disabled = true;
	expect(host.pressed).toBe(false);

	pointerOn(button, 'pointerdown', 2);
	keyOn(button, 'keydown', { key: 'Enter' });
	expect(host.pressed).toBe(false);
	expect(trace).toEqual([true, false]);
});

test('a secondary mouse button does not hold a momentary button', () => {
	const { button, host } = mountButton('momentary');

	button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2, pointerId: 1 }));

	expect(host.pressed).toBe(false);
});

test('naming a held momentary button keeps it held', () => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host);

	pointerOn(button, 'pointerdown');
	host.setAttribute('aria-label', 'Kick');

	expect(host.pressed).toBe(true);
	expect(trace).toEqual([true]);
});

test('a button re-appended after removal latches once per press', async () => {
	const { button, host } = mountButton('latching');
	let changes = 0;

	host.remove();
	await Promise.resolve();
	document.body.append(host);
	host.addEventListener('change', () => (changes += 1));
	button.click();

	expect(host.pressed).toBe(true);
	expect(changes).toBe(1);
});

test('latching wins over momentary', () => {
	const { button, host } = mountButton('momentary latching');

	pointerOn(button, 'pointerdown');
	pointerOn(button, 'pointerup');
	expect(host.pressed).toBe(false);

	button.click();
	expect(host.pressed).toBe(true);
	expect(button.getAttribute('aria-pressed')).toBe('true');
});

test('latching set as a property latches the next press', () => {
	const { button, host } = mountButton('');

	host.latching = true;
	expect(button.getAttribute('aria-pressed')).toBe('false');

	button.click();
	expect(host.pressed).toBe(true);

	host.latching = false;
	expect(host.hasAttribute('latching')).toBe(false);
	expect(button.hasAttribute('aria-pressed')).toBe(false);
});

test('focus() and blur() reach the native button', () => {
	const { button, host } = mountButton('');

	host.focus();
	expect(document.activeElement).toBe(button);

	host.blur();
	expect(document.activeElement).toBe(document.body);
});

test('an undefined from plain JavaScript clears pressed and disabled rather than toggling them', () => {
	const { button, host } = mountButton('disabled pressed latching');

	Reflect.set(host, 'pressed', undefined);
	Reflect.set(host, 'disabled', undefined);
	expect(host.pressed).toBe(false);
	expect(button.getAttribute('aria-pressed')).toBe('false');
	expect(host.hasAttribute('pressed')).toBe(true);
	expect(host.hasAttribute('disabled')).toBe(false);
});

test('a press moves the live state and leaves the pressed attribute as the default', () => {
	const { button, host } = mountButton('pressed latching');

	button.click();
	expect(host.pressed).toBe(false);
	expect(host.defaultPressed).toBe(true);
	expect(host.hasAttribute('pressed')).toBe(true);
});

test('writing the pressed attribute moves a button pressed by hand', () => {
	const { button, host } = mountButton('pressed latching');

	button.click();
	host.setAttribute('pressed', '');
	expect(host.pressed).toBe(true);
	expect(button.getAttribute('aria-pressed')).toBe('true');

	button.click();
	button.click();
	host.removeAttribute('pressed');
	expect(host.pressed).toBe(false);
});

test('defaultPressed reflects, and moves the live state until a press', () => {
	const { button, host } = mountButton('latching');

	host.defaultPressed = true;
	expect(host.hasAttribute('pressed')).toBe(true);
	expect(host.pressed).toBe(true);

	host.pressed = false;
	host.defaultPressed = false;
	host.defaultPressed = true;
	expect(host.hasAttribute('pressed')).toBe(true);
	expect(button.getAttribute('aria-pressed')).toBe('true');

	button.click();
	host.defaultPressed = false;
	expect(host.pressed).toBe(false);
	expect(host.hasAttribute('pressed')).toBe(false);
});

test('a default set before the tag upgrades lands before the live state', async () => {
	document.body.innerHTML = '<pzm-late-button latching></pzm-late-button>';

	const late = document.querySelector<PzmButton>('pzm-late-button');
	assert(late, 'The element was not parsed');

	late.defaultPressed = true;
	late.pressed = false;

	const { PzmButton } = await import('#elements/button.ts');

	customElements.define('pzm-late-button', class extends PzmButton {});
	expect(late.hasAttribute('pressed')).toBe(true);
	expect(late.pressed).toBe(false);
});

test('busy marks the native button busy and leaves it pressable', () => {
	const { button, host } = mountButton('busy latching');

	expect(button.getAttribute('aria-busy')).toBe('true');

	button.click();
	expect(host.pressed).toBe(true);

	host.busy = false;
	expect(button.hasAttribute('aria-busy')).toBe(false);
});

test('a soft-disabled button keeps its tab stop but swallows clicks and holds', () => {
	const { button, host } = mountButton('soft-disabled latching');
	const heard: Array<string> = [];

	for (const type of ['click', 'change']) {
		host.addEventListener(type, () => {
			heard.push(type);
		});
	}

	expect(button.disabled).toBe(false);
	expect(button.getAttribute('aria-disabled')).toBe('true');

	button.click();
	expect(host.pressed).toBe(false);
	expect(heard).toEqual([]);

	host.softDisabled = false;
	button.click();
	expect(host.pressed).toBe(true);
	expect(heard).toEqual(['change', 'click']);
});

test('a soft-disabled momentary button does not hold', () => {
	const { button, host } = mountButton('soft-disabled momentary');

	button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }));

	expect(host.pressed).toBe(false);
});

test('disabled wins over soft-disabled', () => {
	const { button } = mountButton('disabled soft-disabled');

	expect(button.disabled).toBe(true);
	expect(button.hasAttribute('aria-disabled')).toBe(false);
});

test('a momentary button held under Meta releases when Meta lifts', () => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host);

	keyOn(button, 'keydown', { key: 'Meta', metaKey: true });
	keyOn(button, 'keydown', { key: 'Enter', metaKey: true });
	expect(host.pressed).toBe(true);

	keyOn(button, 'keyup', { key: 'Meta' });
	expect(host.pressed).toBe(false);
	expect(trace).toEqual([true, false]);
});

test('a Meta keyup leaves a momentary button held by a pointer alone', () => {
	const { button, host } = mountButton('momentary');

	pointerOn(button, 'pointerdown');
	keyOn(button, 'keyup', { key: 'Meta' });

	expect(host.pressed).toBe(true);
});

test('a cloned button discards the native button it was cloned with', async () => {
	const { host } = mountControl('pzm-button', '', '<span id="label">Play</span>');
	const clone = host.cloneNode(true);
	assert.instanceOf(clone, HTMLElement, 'The clone is not an element');

	document.body.append(clone);
	await nextTask();

	expect(clone.querySelectorAll('button')).toHaveLength(1);
	expect(clone.querySelector('.pzm-button-cap')?.getHTML()).toBe(
		'<span id="pzm-copy-label" data-legend="text">Play</span>',
	);
});

test('a change inside one child leaves the copies of its siblings in place', async () => {
	const { host } = mountControl('pzm-button', '', '<svg data-icon="play"></svg><span>Play</span>');
	const cap = host.querySelector('.pzm-button-cap');
	const label = host.querySelector(':scope > span');

	await nextTask();

	const icon = cap?.firstChild;

	label?.classList.add('is-live');
	await nextTask();

	expect(icon).toBeInstanceOf(SVGElement);
	expect(cap?.firstChild).toBe(icon);
	expect(cap?.querySelector('span')?.className).toBe('is-live');
});

test('controls, expanded and popup on the host reach the native button as ARIA and follow it', () => {
	const { button, host } = mountButton('controls="queue" expanded="false" popup="dialog"');

	expect(button.getAttribute('aria-controls')).toBe('queue');
	expect(button.getAttribute('aria-haspopup')).toBe('dialog');

	host.setAttribute('expanded', 'true');
	expect(button.getAttribute('aria-expanded')).toBe('true');

	host.removeAttribute('expanded');
	expect(button.hasAttribute('aria-expanded')).toBe(false);
});

test('the cap marks each legend by kind, and a cap left with only its LED marks the button blank', async () => {
	const { control, host } = mountControl(
		'pzm-button',
		'',
		'<span class="pzm-led"></span><svg></svg><svg data-pzm-stacked></svg><span>Rec</span>',
	);
	const cap = control.querySelector('.pzm-button-cap');
	const kinds = (): Array<string | undefined> =>
		[...(cap?.querySelectorAll<HTMLElement | SVGElement>(':scope > *') ?? [])].map(
			(part) => part.dataset.legend,
		);

	await nextTask();
	expect(kinds()).toEqual([undefined, 'icon', 'stacked', 'text']);
	expect(cap?.hasAttribute('data-led')).toBe(true);
	expect(control.dataset.blank !== undefined).toBe(false);

	host.innerHTML = '<span class="pzm-led"></span>';
	await nextTask();
	expect(control.dataset.blank !== undefined).toBe(true);
});

test('legend shows the child named for it, and a latched press swaps the released child for the pressed one', async () => {
	const { control, host } = mountControl(
		'pzm-button',
		'latching legend="low"',
		'<svg data-pzm-when="low"></svg><svg data-pzm-when="full"></svg><svg data-pzm-when="pressed"></svg><svg data-pzm-when="released"></svg>',
	);
	const hidden = (): Array<string | undefined> =>
		[...control.querySelectorAll<SVGElement>('[data-pzm-hidden]')].map(
			(part) => part.dataset.pzmWhen,
		);

	await nextTask();
	expect(hidden()).toEqual(['full', 'pressed']);

	host.legend = 'full';
	expect(hidden()).toEqual(['low', 'pressed']);

	host.pressed = true;
	expect(hidden()).toEqual(['low', 'released']);

	host.legend = undefined;
	expect(hidden()).toEqual(['low', 'full', 'released']);
});

test.each([
	[
		'a pointer',
		(button: HTMLButtonElement) => {
			pointerOn(button, 'pointerdown');
		},
	],
	[
		'a key',
		(button: HTMLButtonElement) => {
			keyOn(button, 'keydown', { key: ' ' });
		},
	],
])('putting a momentary button straight back while %s holds it lets go', async (_case, hold) => {
	const { button, host } = mountButton('momentary');
	const trace = holdTrace(host);

	hold(button);
	document.body.append(host);
	await Promise.resolve();

	expect(trace).toEqual([true, false]);
});
