import type { FieldDrag } from '#elements/field-drag.ts';
import type { ValueAxis } from '#elements/value-axis.ts';
import type { DragGrab, DragValues } from '#elements/value-drag.ts';
import type { ValueReason } from '#elements/value-event.ts';
import type { BoxProbe } from '#lib/check-styles.ts';
import type { FieldAxis } from '#lib/field.ts';
import type { PressArbiter } from '#lib/press-arbiter.ts';
import type { ValueSpec } from '#lib/value-mapping.ts';

import { requireChild, template } from '#element/render.ts';
import { createFieldDrag, fieldGrab } from '#elements/field-drag.ts';
import { PzmFormElement } from '#elements/form-element.ts';
import { Readout } from '#elements/readout.ts';
import { axisAttributes, valueAxis, writeSliderAria } from '#elements/value-axis.ts';
import { PzmValueEvent } from '#elements/value-event.ts';
import { pointerPosition } from '#lib/field.ts';
import { focusByPointer } from '#lib/focus-by-pointer.ts';
import { clampProportion, toNumber } from '#lib/math.ts';
import { isMenuPress, isResetPress } from '#lib/modifier-press.ts';
import { bindPresses } from '#lib/press-arbiter.ts';
import { resetKeys } from '#lib/value-mapping.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-xy': PzmXy;
	}
}

const axes = ['x', 'y'] as const;

const keyMoves = new Map<string, [FieldAxis, string]>([
	['ArrowDown', ['y', 'ArrowDown']],
	['ArrowLeft', ['x', 'ArrowLeft']],
	['ArrowRight', ['x', 'ArrowRight']],
	['ArrowUp', ['y', 'ArrowUp']],
	['End', ['x', 'PageUp']],
	['Home', ['x', 'PageDown']],
	['PageDown', ['y', 'PageDown']],
	['PageUp', ['y', 'PageUp']],
]);

const orientations = { x: 'horizontal', y: 'vertical' } as const;

const renderXy = template(
	/* HTML */ `
		<div class="pzm-xy">
			<div class="pzm-xy-reticle" aria-hidden="true"></div>
			<div class="pzm-xy-field" aria-hidden="true"></div>
			<div class="pzm-xy-puck">
				<div class="pzm-xy-axis" data-pzm-axis="x" role="slider" tabindex="0"></div>
				<div
					class="pzm-xy-axis"
					data-pzm-axis="y"
					role="slider"
					tabindex="-1"
					aria-hidden="true"
				></div>
			</div>
			<div class="pzm-xy-readout" aria-hidden="true" popover="manual"><span></span></div>
		</div>
	`,
	HTMLDivElement,
);

export class PzmXy extends PzmFormElement {
	static override readonly observedAttributes = [
		...PzmFormElement.observedAttributes,
		...axisAttributes('x-'),
		...axisAttributes('y-'),
		'name',
		'readout',
		'x',
		'x-label',
		'x-origin',
		'y',
		'y-label',
		'y-origin',
	];

	get doublePress(): 'none' | 'reset' {
		return this.getAttribute('double-press') === 'reset' ? 'reset' : 'none';
	}

	set doublePress(gesture: 'none' | 'reset' | undefined) {
		this.reflect('double-press', gesture);
	}

	get dragging(): boolean {
		return this.hasState('dragging');
	}

	get formatValue(): ((value: number, axis: FieldAxis) => string) | undefined {
		return this.#formatValue;
	}

	set formatValue(format: ((value: number, axis: FieldAxis) => string) | undefined) {
		this.#formatValue = format;
		this.render();
	}

	// fallow-ignore-next-line code-duplication -- one accessor pair per property
	get pointerType(): string | undefined {
		return this.#presses?.pointerType(this.#gesture.drag);
	}

	get readout(): boolean {
		return this.hasAttribute('readout');
	}

	set readout(isEnabled: boolean) {
		this.reflect('readout', isEnabled);
	}

	get revealed(): boolean {
		return this.hasState('revealed');
	}

	get x(): number {
		return this.#axes.x.model.value;
	}

	set x(next: null | number | undefined) {
		this.#write('x', next);
	}

	get xDefault(): number | undefined {
		return this.optionalNumberAttribute('x-default');
	}

	set xDefault(value: number | undefined) {
		this.reflect('x-default', value);
	}

	get xKeyStep(): number | undefined {
		return this.optionalNumberAttribute('x-key-step');
	}

	set xKeyStep(value: number | undefined) {
		this.reflect('x-key-step', value);
	}

	get xLabel(): string | undefined {
		return this.getAttribute('x-label') ?? undefined;
	}

	set xLabel(label: string | undefined) {
		this.reflect('x-label', label);
	}

	get xMax(): number {
		return this.numberAttribute('x-max', 100);
	}

	set xMax(value: number | undefined) {
		this.reflect('x-max', value);
	}

	get xMidpoint(): number | undefined {
		return this.optionalNumberAttribute('x-midpoint');
	}

	set xMidpoint(value: number | undefined) {
		this.reflect('x-midpoint', value);
	}

	get xMin(): number {
		return this.numberAttribute('x-min', 0);
	}

	set xMin(value: number | undefined) {
		this.reflect('x-min', value);
	}

	get xOrigin(): number | undefined {
		return this.optionalNumberAttribute('x-origin');
	}

	set xOrigin(value: number | undefined) {
		this.reflect('x-origin', value);
	}

	get xSpokenStep(): number | undefined {
		return this.optionalNumberAttribute('x-spoken-step');
	}

	set xSpokenStep(value: number | undefined) {
		this.reflect('x-spoken-step', value);
	}

	get xStep(): number {
		return this.numberAttribute('x-step', 1);
	}

	set xStep(value: number | undefined) {
		this.reflect('x-step', value);
	}

	get xTaper(): ValueSpec['taper'] {
		return this.getAttribute('x-taper') === 'log' ? 'log' : 'linear';
	}

	set xTaper(curve: undefined | ValueSpec['taper']) {
		this.reflect('x-taper', curve);
	}

	get y(): number {
		return this.#axes.y.model.value;
	}

	set y(next: null | number | undefined) {
		this.#write('y', next);
	}

	get yDefault(): number | undefined {
		return this.optionalNumberAttribute('y-default');
	}

	set yDefault(value: number | undefined) {
		this.reflect('y-default', value);
	}

	get yKeyStep(): number | undefined {
		return this.optionalNumberAttribute('y-key-step');
	}

	set yKeyStep(value: number | undefined) {
		this.reflect('y-key-step', value);
	}

	get yLabel(): string | undefined {
		return this.getAttribute('y-label') ?? undefined;
	}

	set yLabel(label: string | undefined) {
		this.reflect('y-label', label);
	}

	get yMax(): number {
		return this.numberAttribute('y-max', 100);
	}

	set yMax(value: number | undefined) {
		this.reflect('y-max', value);
	}

	get yMidpoint(): number | undefined {
		return this.optionalNumberAttribute('y-midpoint');
	}

	set yMidpoint(value: number | undefined) {
		this.reflect('y-midpoint', value);
	}

	get yMin(): number {
		return this.numberAttribute('y-min', 0);
	}

	set yMin(value: number | undefined) {
		this.reflect('y-min', value);
	}

	get yOrigin(): number | undefined {
		return this.optionalNumberAttribute('y-origin');
	}

	set yOrigin(value: number | undefined) {
		this.reflect('y-origin', value);
	}

	get ySpokenStep(): number | undefined {
		return this.optionalNumberAttribute('y-spoken-step');
	}

	set ySpokenStep(value: number | undefined) {
		this.reflect('y-spoken-step', value);
	}

	get yStep(): number {
		return this.numberAttribute('y-step', 1);
	}

	set yStep(value: number | undefined) {
		this.reflect('y-step', value);
	}

	get yTaper(): ValueSpec['taper'] {
		return this.getAttribute('y-taper') === 'log' ? 'log' : 'linear';
	}

	set yTaper(curve: undefined | ValueSpec['taper']) {
		this.reflect('y-taper', curve);
	}

	protected override readonly boxProbe: BoxProbe = {
		property: 'margin-bottom',
		selector: '[popover]',
	};

	protected override readonly control = renderXy();

	protected override readonly sheet = 'xy.css';

	readonly #axes: Record<FieldAxis, ValueAxis> = {
		x: valueAxis(this, 'x-', { speak: () => this.#speaker('x') }),
		y: valueAxis(this, 'y-', { speak: () => this.#speaker('y') }),
	};

	#currentAxis: FieldAxis = 'x';

	readonly #field = requireChild(this.control, '.pzm-xy-field', HTMLDivElement);

	#formatValue: ((value: number, axis: FieldAxis) => string) | undefined;

	readonly #gesture = this.#createGesture();

	readonly #parts: Record<FieldAxis, HTMLDivElement> = {
		x: requireChild(this.control, '[data-pzm-axis="x"]', HTMLDivElement),
		y: requireChild(this.control, '[data-pzm-axis="y"]', HTMLDivElement),
	};

	#presses: PressArbiter | undefined;

	readonly #puck = requireChild(this.control, '.pzm-xy-puck', HTMLDivElement);

	readonly #readout = new Readout(requireChild(this.control, '.pzm-xy-readout', HTMLDivElement));

	attributeChangedCallback(name: string): void {
		if ((name === 'x' || name === 'y') && this.#isDragging()) return;
		if (name === 'disabled' && this.isDisabled()) this.#presses?.end();

		this.#respec(name);
	}

	override connectedCallback(): void {
		this.upgradeProperties(
			'doublePress',
			'readout',
			'xDefault',
			'xKeyStep',
			'xLabel',
			'xMax',
			'xMidpoint',
			'xMin',
			'xOrigin',
			'xSpokenStep',
			'xStep',
			'xTaper',
			'yDefault',
			'yKeyStep',
			'yLabel',
			'yMax',
			'yMidpoint',
			'yMin',
			'yOrigin',
			'ySpokenStep',
			'yStep',
			'yTaper',
			'formatValue',
			'x',
			'y',
		);
		super.connectedCallback();
	}

	protected connect(signal: AbortSignal): void {
		const xy = this.control;

		this.render();
		this.#bindPointer(xy, signal);
		this.#bindKeys(xy, signal);
	}

	protected override disabledChanged(): void {
		if (this.isDisabled()) this.#presses?.end();
		this.render();
	}

	protected override focusTarget(): HTMLElement {
		return this.#parts[this.#currentAxis];
	}

	protected render(): void {
		if (!this.isBound()) return;

		const { style } = this.control;

		for (const axis of axes) {
			const model = this.#axes[axis].model;
			const mapping = model.mapping();
			const origin = this.optionalNumberAttribute(`${axis}-origin`) ?? mapping.bounds[0];

			style.setProperty(`--_pzm-xy-${axis}`, String(mapping.proportionOf(model.value)));
			style.setProperty(`--_pzm-xy-${axis}-origin`, String(mapping.proportionOf(origin)));
		}
		this.#renderAria();
		this.#renderForm();
		this.#renderReadout();
	}

	protected reset(): void {
		if (this.#isDragging()) return;

		this.#respec(...axes);
	}

	protected restoreState(state: string): void {
		const [x = NaN, y = NaN] = state.split(',').map(Number);

		this.x = x;
		this.y = y;
	}

	#axisText(axis: FieldAxis): string {
		const { value } = this.#axes[axis].model;

		return this.#labelled(axis, this.#formatValue?.(value, axis) ?? String(value));
	}

	#bindKeys(xy: HTMLElement, signal: AbortSignal): void {
		xy.addEventListener(
			'keydown',
			(event) => {
				if (this.isDisabled() || event.defaultPrevented) return;

				const move = keyMoves.get(event.key);
				if (!move && !(resetKeys.has(event.key) && this.#hasDefault())) return;

				event.preventDefault();
				this.#gesture.reveal.revealKeys();
				if (move) this.#keyTo(...move);
				else this.#reset();
				this.#renderReadout();
			},
			{ signal },
		);
		xy.addEventListener(
			'focusout',
			(event) => {
				// A key on the other axis moves focus between the two parts
				if (event.relatedTarget instanceof Node && xy.contains(event.relatedTarget)) return;
				this.#gesture.reveal.concealKeys();
			},
			{ signal },
		);
		signal.addEventListener('abort', this.#gesture.reveal.concealKeys, { once: true });
	}

	#bindPointer(xy: HTMLElement, signal: AbortSignal): void {
		// A press on the field would take focus off the axis part and select the page's text
		xy.addEventListener(
			'mousedown',
			(event) => {
				event.preventDefault();
			},
			{ signal },
		);
		this.#presses = bindPresses(
			xy,
			{
				admit: (event) => {
					if (isMenuPress(event) || this.isDisabled()) return false;

					focusByPointer(this.focusTarget());
					if (!isResetPress(event)) return true;

					this.#reset();

					return false;
				},
				owners: [this.#gesture.drag],
			},
			signal,
		);
	}

	#commit(next: DragValues, reason: ValueReason): void {
		if (this.#input(next, reason)) this.dispatchEvent(new PzmValueEvent('change', reason));
	}

	#createGesture(): FieldDrag<DragGrab> {
		return createFieldDrag(this, {
			changed: () => {
				this.#renderReadout();
			},
			control: this.control,
			doublePressed: () => {
				if (this.doublePress === 'reset' && !this.isDisabled()) this.#reset();
			},
			grab: (event) => this.#grab(event),
			input: (_grab, next) => {
				this.#input(next, 'drag');
			},
			release: (_grab, moved) => {
				if (moved.length > 0) this.dispatchEvent(new PzmValueEvent('change', 'drag'));
			},
			toggleState: (state, isOn) => {
				this.toggleState(state, isOn);
			},
		});
	}

	#grab(event: PointerEvent): DragGrab {
		const field = this.#field.getBoundingClientRect();
		const puck = this.#puck.getBoundingClientRect();
		const x = this.#axes.x.model;
		const y = this.#axes.y.model;
		const travel = {
			x: { model: x, travelPx: Math.max(1, field.width - puck.width) },
			y: { model: y, travelPx: Math.max(1, field.height - puck.height) },
		};
		if (event.target instanceof Node && this.#puck.contains(event.target)) {
			return fieldGrab(travel);
		}

		const position = pointerPosition(event);
		const at = {
			x: (position.x - field.left - puck.width / 2) / travel.x.travelPx,
			y: (position.y + field.bottom - puck.height / 2) / travel.y.travelPx,
		};

		return {
			...fieldGrab({
				x: { ...travel.x, fromProportion: clampProportion(at.x) },
				y: { ...travel.y, fromProportion: clampProportion(at.y) },
			}),
			jump: { x: x.mapping().valueAt(at.x), y: y.mapping().valueAt(at.y) },
		};
	}

	#hasDefault(): boolean {
		return this.xDefault !== undefined || this.yDefault !== undefined;
	}

	#input(next: DragValues, reason: ValueReason): boolean {
		let hasMoved = false;

		for (const axis of axes) {
			if (this.#axes[axis].model.input(next[axis] ?? NaN)) hasMoved = true;
		}
		if (!hasMoved) return false;

		this.render();
		this.dispatchEvent(new PzmValueEvent('input', reason));

		return true;
	}

	#isDragging(): boolean {
		return this.#presses?.current(this.#gesture.drag) !== undefined;
	}

	#keyTo(axis: FieldAxis, key: string): void {
		const { keyTarget, model } = this.#axes[axis];
		const hasMoved = model.input(keyTarget(key) ?? NaN);

		this.#currentAxis = axis;
		this.render();
		this.#parts[axis].focus();
		if (!hasMoved) return;

		this.dispatchEvent(new PzmValueEvent('input', 'key'));
		this.dispatchEvent(new PzmValueEvent('change', 'key'));
	}

	#labelled(axis: FieldAxis, text: string): string {
		return `${this.getAttribute(`${axis}-label`) ?? axis.toUpperCase()} ${text}`;
	}

	#renderAria(): void {
		const x = this.#axes.x.spoken();
		const y = this.#axes.y.spoken();
		const texts = {
			x: this.#labelled('x', x.text ?? String(x.now)),
			y: this.#labelled('y', y.text ?? String(y.now)),
		};
		const spoken = {
			x: { now: x.now, text: `${texts.x}, ${texts.y}` },
			y: { now: y.now, text: `${texts.y}, ${texts.x}` },
		};

		for (const axis of axes) {
			const part = this.#parts[axis];
			const isCurrent = axis === this.#currentAxis;

			writeSliderAria(part, {
				bounds: this.#axes[axis].model.mapping().bounds,
				isDisabled: this.isDisabled(),
				isHidden: !isCurrent,
				orientation: orientations[axis],
				spoken: spoken[axis],
				tabStop: isCurrent ? '0' : '-1',
			});
			this.forwardNaming(part, true);
		}
	}

	#renderForm(): void {
		const { x, y } = this;

		this.writeFormFields(
			[
				['x', x],
				['y', y],
			],
			`${String(x)},${String(y)}`,
		);
	}

	#renderReadout(): void {
		this.#readout.show({
			anchor: this.#puck,
			isOpen: this.#gesture.reveal.isRevealed && this.readout,
			text: `${this.#axisText('x')}, ${this.#axisText('y')}`,
		});
	}

	#reset(): void {
		this.#commit({ x: this.xDefault, y: this.yDefault }, 'reset');
	}

	#respec(...forgotten: Array<string>): void {
		for (const axis of axes) {
			this.#axes[axis].model.respec(
				this.numberAttribute(axis, this.numberAttribute(`${axis}-min`, 0)),
				{ forgetAsk: forgotten.includes(axis) },
			);
		}
		this.render();
	}

	// A new function each time, so the axis never reuses the words of a formatter that reads outside state
	#speaker(axis: FieldAxis): ((value: number) => string) | undefined {
		const format = this.#formatValue;

		return format && ((value) => format(value, axis));
	}

	#write(axis: FieldAxis, next: null | number | undefined): void {
		if (this.#isDragging()) return;

		// A framework removes a prop by setting the property to `undefined`
		if (next === undefined || next === null) {
			this.#respec(axis);
			return;
		}

		if (this.#axes[axis].model.write(toNumber(next))) this.render();
	}
}
