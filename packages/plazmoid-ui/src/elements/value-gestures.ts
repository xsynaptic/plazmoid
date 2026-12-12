import type { Reveal } from '#elements/reveal.ts';
import type { ValueAxis } from '#elements/value-axis.ts';
import type { ValueReason } from '#elements/value-event.ts';
import type { KeyScrub } from '#lib/key-scrub.ts';
import type { PressOwner } from '#lib/press-arbiter.ts';

import { requireChild } from '#element/render.ts';
import { ValueEntry } from '#elements/value-entry.ts';
import { createDoublePress } from '#lib/double-press.ts';
import { focusByPointer } from '#lib/focus-by-pointer.ts';
import { createKeyScrub } from '#lib/key-scrub.ts';
import { isMenuPress, isResetPress } from '#lib/modifier-press.ts';
import { repeatPress } from '#lib/repeat-press.ts';
import { resetKeys } from '#lib/value-mapping.ts';

interface GestureHost {
	axis: ValueAxis;
	change: (reason: ValueReason) => void;
	doublePress: () => 'entry' | 'none' | 'reset';
	entryId: string;
	entryText: () => string;
	forwardNaming: (target: Element, isNamed: boolean) => void;
	hasEntry: () => boolean;
	input: (next: number, reason: ValueReason) => boolean;
	isDisabled: () => boolean;
	isDragging: () => boolean;
	parse: (text: string) => number;
	render: () => void;
	reveal: Reveal;
	scrubChanged: () => void;
	scrubsKeyRepeat: () => boolean;
	springTarget: () => number | undefined;
	tapTarget: () => number | undefined;
	toggleState: (state: 'editing' | 'springing', isOn: boolean) => void;
}

interface ArrowPart {
	isAccelerating: () => boolean;
	key: string;
}

export class ValueGestures {
	readonly doublePress = createDoublePress();

	#arrowFrom: number | undefined;

	readonly #control: HTMLElement;

	readonly #entry: ValueEntry;

	// The part that holds focus, the role and the keys; the control itself on all but the strip
	readonly #focus: HTMLElement;

	readonly #host: GestureHost;

	readonly #keyScrub: KeyScrub<ValueReason, number>;

	readonly #signal: AbortSignal;

	constructor(
		host: GestureHost,
		{ control, focus }: { control: HTMLElement; focus: HTMLElement },
		signal: AbortSignal,
	) {
		this.#host = host;
		this.#control = control;
		this.#focus = focus;
		this.#signal = signal;
		this.#entry = this.#bindEntry();
		this.#keyScrub = createKeyScrub(({ from, source }) => {
			host.scrubChanged();
			if (host.axis.model.value !== from) host.change(source);
		}, signal);
		this.#bindKeys();
		signal.addEventListener('abort', host.reveal.concealKeys, { once: true });
	}

	admit(event: PointerEvent): boolean {
		const host = this.#host;

		if (isMenuPress(event) || host.isDisabled() || this.isEditing()) return false;

		host.toggleState('springing', false);
		// A click listener above makes WebKit send a tap's compatibility mousedown, which blurs the entry a double tap just opened
		if (event.pointerType === 'touch') event.preventDefault();
		focusByPointer(this.#focus);
		if (!isResetPress(event)) return true;

		this.reset();

		return false;
	}

	arrow(part: HTMLElement, { isAccelerating, key }: ArrowPart): PressOwner<unknown> {
		const host = this.#host;

		return repeatPress(
			part,
			{
				press: (event) => {
					if (isMenuPress(event) || host.isDisabled() || this.isEditing() || this.isHeld()) {
						return false;
					}

					host.toggleState('springing', false);
					focusByPointer(this.#focus);
					this.#arrowFrom = host.axis.model.value;
					part.toggleAttribute('data-pzm-pressed', true);

					return true;
				},
				release: () => {
					const from = this.#arrowFrom;

					this.#arrowFrom = undefined;
					part.toggleAttribute('data-pzm-pressed', false);
					if (host.axis.model.value !== from) host.change('arrow');
				},
				step: (steps) => this.#stepArrow(key, isAccelerating() ? steps : 1),
			},
			this.#signal,
		);
	}

	end(): void {
		this.#entry.close(false);
		this.#keyScrub.end();
	}

	isEditing(): boolean {
		return this.#entry.isOpen;
	}

	isHeld(): boolean {
		return this.#keyScrub.current() !== undefined || this.#arrowFrom !== undefined;
	}

	lift(event: PointerEvent, isEngaged: boolean): void {
		const host = this.#host;
		const tap = isEngaged ? undefined : host.tapTarget();

		if (tap !== undefined) {
			this.doublePress.forget();
			this.#commit(tap, 'tap');
			return;
		}
		if (!this.doublePress.press(event) || host.springTarget() !== undefined) return;

		const gesture = host.doublePress();

		if (gesture === 'reset') this.reset();
		else if (gesture === 'entry' && host.hasEntry()) this.#entry.open();
	}

	reset(): void {
		this.#commit(this.#host.axis.default() ?? NaN, 'reset');
	}

	scrubFrom(): number | undefined {
		return this.#keyScrub.current()?.from;
	}

	springBack(): void {
		const host = this.#host;
		const { model } = host.axis;
		const target = host.springTarget();
		if (target === undefined) return;

		// Set before the commit so a `change` listener reading styles sees the glide
		if (model.mapping().snap(target) !== model.value) host.toggleState('springing', true);
		this.#commit(target, 'spring');
	}

	#bindEntry(): ValueEntry {
		const host = this.#host;
		const input = requireChild(this.#control, 'input', HTMLInputElement);

		// Chrome's issues panel flags a form field with no id or name; a `name` would submit it
		input.id = host.entryId;

		const entry = new ValueEntry(input, {
			commit: (text) => {
				this.#commit(host.parse(text), 'entry');
			},
			text: host.entryText,
			toggle: (isOpen) => {
				if (isOpen) host.forwardNaming(input, true);
				host.toggleState('editing', isOpen);
				host.render();
			},
		});

		entry.bind(this.#focus, this.#signal);

		return entry;
	}

	#bindKeys(): void {
		const control = this.#control;
		const host = this.#host;
		const signal = this.#signal;

		control.addEventListener(
			'keydown',
			(event) => {
				if (this.#ignoresKey(event)) return;

				host.toggleState('springing', false);
				if (event.key === 'Enter') {
					if (host.springTarget() !== undefined || !host.hasEntry()) return;

					event.preventDefault();
					this.#entry.open();
					return;
				}

				const isReset = resetKeys.has(event.key);
				const next = isReset ? host.axis.default() : host.axis.keyTarget(event.key);
				if (next === undefined) return;

				event.preventDefault();
				host.reveal.revealKeys();
				this.#keyTo(event, next, isReset ? 'reset' : 'key');
				host.scrubChanged();
			},
			{ signal },
		);
		control.addEventListener(
			'keyup',
			(event) => {
				const isMeta = event.key === 'Meta';

				this.#keyScrub.lift(event);
				if (isMeta && host.isDragging()) return;
				if (isMeta || host.axis.keyTarget(event.key) !== undefined) this.springBack();
			},
			{ signal },
		);
		this.#focus.addEventListener(
			'blur',
			() => {
				this.#keyScrub.end();
				host.reveal.concealKeys();
				this.springBack();
			},
			{ signal },
		);
	}

	#commit(next: number, reason: ValueReason, direction: -1 | 0 | 1 = 0): void {
		const host = this.#host;
		const landed = Number.isFinite(next) ? host.axis.model.land(next, direction) : next;

		if (host.input(landed, reason)) host.change(reason);
	}

	#ignoresKey(event: KeyboardEvent): boolean {
		if (this.#host.isDisabled() || event.defaultPrevented) return true;

		return event.target !== this.#focus || this.#arrowFrom !== undefined;
	}

	#keyTo(event: KeyboardEvent, next: number, reason: ValueReason): void {
		const host = this.#host;
		const { model } = host.axis;

		if (event.repeat && host.scrubsKeyRepeat()) {
			this.#keyScrub.repeat(event, reason, model.value);
			host.input(next, reason);
			return;
		}

		this.#keyScrub.end();
		this.#commit(next, reason, next > model.value ? 1 : -1);
	}

	#stepArrow(key: string, steps: number): boolean {
		const host = this.#host;
		const { keyTarget, model } = host.axis;
		const from = model.value;
		const detent = host.axis.detent();
		const caught = detent === undefined ? undefined : model.mapping().snap(detent);
		let next = from;

		for (let step = 0; step < steps; step++) {
			const target = keyTarget(key, next);
			if (target === undefined || target === next) break;

			next = target;
			if (next === caught) break;
		}
		if (next === from) return false;

		return host.input(model.land(next, next > from ? 1 : -1), 'arrow');
	}
}
