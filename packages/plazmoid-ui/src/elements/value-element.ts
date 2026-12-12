import type { ReadoutOptions } from '#elements/readout.ts';
import type { Reveal } from '#elements/reveal.ts';
import type { DragGrab, DragTravel, Held, LineTravel } from '#elements/value-drag.ts';
import type { ValueReason } from '#elements/value-event.ts';
import type { HoverPreview } from '#lib/hover-preview.ts';
import type { PressArbiter, PressOwner } from '#lib/press-arbiter.ts';
import type { ScrubState } from '#lib/scrub.ts';
import type { ValueMapping } from '#lib/value-mapping.ts';
import type { ValueModel } from '#lib/value-model.ts';

import { readPxProperty } from '#element/read-px-property.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { PzmFormElement } from '#elements/form-element.ts';
import { isUnanchored, Readout } from '#elements/readout.ts';
import { createReveal } from '#elements/reveal.ts';
import { axisAttributes, valueAxis, writeSliderAria } from '#elements/value-axis.ts';
import { createValueDrag, lineGrab } from '#elements/value-drag.ts';
import { PzmValueEvent, valueEvent } from '#elements/value-event.ts';
import { ValueGestures } from '#elements/value-gestures.ts';
import { bindHoverPreview } from '#lib/hover-preview.ts';
import { toNumber } from '#lib/math.ts';
import { parseNumberList } from '#lib/number-list.ts';
import { bindPresses } from '#lib/press-arbiter.ts';

declare const __DEV__: boolean;

declare global {
	interface HTMLElementEventMap {
		'pzm-readout': Event;
		'pzm-reveal': Event;
		'pzm-value-hover': Event;
	}
}

export interface ReadoutShown {
	isOpen: boolean;
	value: number | undefined;
}

interface HoverBinding {
	canShow?: () => boolean;
	changed?: () => void;
	place?: () => void;
	valueAt: (event: PointerEvent) => number | undefined;
}

export interface ValueNotation {
	format: (value: number) => string;
	parse: (text: string) => number;
	speak?: (value: number) => string;
}

const fallbackTravelPx = 160;

let instanceCount = 0;

const proportionAttributes = new Set(['max', 'midpoint', 'min', 'notched', 'positions', 'taper']);

const roleAttributes = [
	'aria-disabled',
	'aria-orientation',
	'aria-valuemax',
	'aria-valuemin',
	'aria-valuenow',
	'aria-valuetext',
	'role',
	'tabindex',
];

export interface ValueLink {
	change: (reason: undefined | ValueReason) => void;
	input: (next: number, reason: undefined | ValueReason, isMover?: boolean) => boolean;
	isDisabled: () => boolean;
	isHeld: () => boolean;
	model: ValueModel;
	reset: () => void;
}

// Filled from inside the class, so it reaches protected members and nothing lands on the element's public type
let link: (element: PzmValueElement) => ValueLink;

export function linkValue(element: PzmValueElement): ValueLink {
	return link(element);
}

export abstract class PzmValueElement extends PzmFormElement {
	static override readonly observedAttributes = [
		...PzmFormElement.observedAttributes,
		...axisAttributes(''),
		'detent',
		'notched',
		'origin',
		'readout',
		'positions',
		'tabindex',
		'value',
	];

	static {
		link = (element) => ({
			change: (reason) => {
				element.dispatchEvent(valueEvent('change', reason));
			},
			input: (next, reason, isMover = false) =>
				(isMover || !element.#isHeld()) && element.input(next, reason),
			isDisabled: () => element.isDisabled(),
			isHeld: () => element.#isHeld(),
			model: element.#model,
			reset: () => {
				if (!element.#isHeld()) element.#gestures?.reset();
			},
		});
	}

	get cancelling(): boolean {
		return this.hasState('cancelling');
	}

	get default(): number | undefined {
		return this.optionalNumberAttribute('default');
	}

	set default(value: number | undefined) {
		this.reflect('default', value);
	}

	get detent(): number | undefined {
		return this.optionalNumberAttribute('detent');
	}

	set detent(value: number | undefined) {
		this.reflect('detent', value);
	}

	get dimmed(): boolean {
		return this.hasAttribute('dimmed');
	}

	set dimmed(isDimmed: boolean) {
		this.reflect('dimmed', isDimmed);
	}

	get doublePress(): 'entry' | 'none' | 'reset' {
		const gesture = this.getAttribute('double-press');

		return gesture === 'none' || gesture === 'reset' ? gesture : 'entry';
	}

	set doublePress(gesture: 'entry' | 'none' | 'reset' | undefined) {
		this.reflect('double-press', gesture);
	}

	get dragging(): boolean {
		return this.hasState('dragging');
	}

	get entry(): 'none' | undefined {
		return this.getAttribute('entry') === 'none' ? 'none' : undefined;
	}

	set entry(gesture: 'none' | undefined) {
		this.reflect('entry', gesture);
	}

	get formatEntry(): ((value: number) => string) | undefined {
		return this.#formatEntry;
	}

	set formatEntry(format: ((value: number) => string) | undefined) {
		this.#formatEntry = format;
	}

	get formatSpokenValue(): ((value: number) => string) | undefined {
		return this.#formatSpokenValue;
	}

	set formatSpokenValue(format: ((value: number) => string) | undefined) {
		this.#formatSpokenValue = format;
		this.render();
	}

	get formatValue(): ((value: number) => string) | undefined {
		return this.#formatValue;
	}

	set formatValue(format: ((value: number) => string) | undefined) {
		this.#formatValue = format;
		this.render();
	}

	get hoverValue(): number | undefined {
		return this.#hover?.value();
	}

	get keyStep(): number | undefined {
		return this.optionalNumberAttribute('key-step');
	}

	set keyStep(value: number | undefined) {
		this.reflect('key-step', value);
	}

	get max(): number {
		return this.numberAttribute('max', 100);
	}

	set max(value: number | undefined) {
		this.reflect('max', value);
	}

	get midpoint(): number | undefined {
		return this.optionalNumberAttribute('midpoint');
	}

	set midpoint(value: number | undefined) {
		this.reflect('midpoint', value);
	}

	get min(): number {
		return this.numberAttribute('min', 0);
	}

	set min(value: number | undefined) {
		this.reflect('min', value);
	}

	get notched(): boolean {
		return this.hasAttribute('notched');
	}

	set notched(isNotched: boolean) {
		this.reflect('notched', isNotched);
	}

	get origin(): number | undefined {
		return this.optionalNumberAttribute('origin');
	}

	set origin(value: number | undefined) {
		this.reflect('origin', value);
	}

	get parseValue(): ((text: string) => number) | undefined {
		return this.#parseValue;
	}

	set parseValue(parse: ((text: string) => number) | undefined) {
		this.#parseValue = parse;
	}

	get pointerType(): string | undefined {
		const pointer = this.#pointer;

		return pointer?.presses.pointerType(pointer.drag);
	}

	/** The values a stepped control stops at, spaced evenly along the travel whatever their spacing */
	get positions(): Array<number> | undefined {
		return parseNumberList(this.getAttribute('positions'));
	}

	set positions(positions: Array<number> | undefined) {
		this.reflect('positions', positions?.join(' '));
	}

	get readout(): boolean {
		return this.hasAttribute('readout');
	}

	set readout(isShown: boolean) {
		this.reflect('readout', isShown);
	}

	/** What a readout shows now, whether or not the control draws one: no value while it is closed or holds the entry */
	get readoutShown(): ReadoutShown {
		const { isOpen, value } = this.#shown();

		return { isOpen, value: isOpen ? value : undefined };
	}

	get revealed(): boolean {
		return this.hasState('revealed');
	}

	/** Rounds the value assistive technology hears, in value units; the value itself is untouched */
	get spokenStep(): number | undefined {
		return this.optionalNumberAttribute('spoken-step');
	}

	set spokenStep(value: number | undefined) {
		this.reflect('spoken-step', value);
	}

	get step(): number {
		return this.numberAttribute('step', 1);
	}

	set step(value: number | undefined) {
		this.reflect('step', value);
	}

	get taper(): 'linear' | 'log' {
		return this.getAttribute('taper') === 'log' ? 'log' : 'linear';
	}

	set taper(curve: 'linear' | 'log' | undefined) {
		this.reflect('taper', curve);
	}

	get value(): number {
		return this.#model.value;
	}

	set value(next: null | number | undefined) {
		// A framework removes a prop by setting the property to `undefined`
		if (next === undefined || next === null) {
			this.reset();
			return;
		}

		const value = toNumber(next);

		if (this.#isHeld()) {
			this.#writeHeld(value);
			return;
		}

		if (this.#model.write(value)) this.render();
	}

	get valueText(): string {
		return this.#textFor(this.#model.value);
	}

	protected abstract override readonly control: HTMLElement;

	// `Number.parseFloat`, as `Number('')` is 0; an emptied field should leave the value alone
	protected readonly notation: ValueNotation = { format: String, parse: Number.parseFloat };

	// A subclass adding an input to `isWrapping()` has to observe it
	readonly #axis = valueAxis(this, '', {
		isWrapping: () => this.isWrapping(),
		speak: () => this.#formatSpokenValue ?? this.#formatValue ?? this.notation.speak,
		stops: () => {
			const { detent, positions } = this;

			return {
				...(detent === undefined ? {} : { detent }),
				isNotched: this.notched,
				...(positions ? { positions } : {}),
			};
		},
	});

	#formatEntry: ((value: number) => string) | undefined;

	#formatSpokenValue: ((value: number) => string) | undefined;

	#formatValue: ((value: number) => string) | undefined;

	#gestures: undefined | ValueGestures;

	#heldAt: number | undefined;

	#hover: HoverPreview | undefined;

	readonly #instance = String((instanceCount += 1));

	readonly #model = this.#axis.model;

	#parseValue: ((text: string) => number) | undefined;

	#pointer: undefined | { drag: PressOwner<Held<DragGrab>>; presses: PressArbiter };

	#readout: undefined | { anchor: HTMLElement; bubble: Readout };

	#readoutAnnounced: ReadoutShown = { isOpen: false, value: undefined };

	#reveal: Reveal | undefined;

	attributeChangedCallback(name: string): void {
		if (name === 'value') {
			this.reset();
			return;
		}
		if (name === 'disabled' && this.isDisabled()) this.#endHolds();

		this.#model.respec(this.numberAttribute('value', this.min));
		if (proportionAttributes.has(name) && this.isBound()) this.proportionsChanged();
		this.render();
	}

	override connectedCallback(): void {
		this.upgradeProperties(
			'default',
			'dimmed',
			'doublePress',
			'entry',
			'max',
			'midpoint',
			'min',
			'notched',
			'origin',
			'readout',
			'spokenStep',
			'step',
			'taper',
			'positions',
			'detent',
			'formatEntry',
			'formatValue',
			'formatSpokenValue',
			'keyStep',
			'parseValue',
			'value',
		);
		super.connectedCallback();
	}

	protected arrowOwners(
		arrows: Array<[part: HTMLElement, key: 'ArrowDown' | 'ArrowUp']>,
	): Array<PressOwner<unknown>> {
		const gestures = this.#gestures;
		if (!gestures) return [];

		return arrows.map(([part, key]) =>
			gestures.arrow(part, { isAccelerating: () => this.positions === undefined, key }),
		);
	}

	protected bindGestures(
		signal: AbortSignal,
		grab: (event: PointerEvent) => LineTravel | undefined,
	): void {
		const control = this.control;
		const bubble = control.querySelector<HTMLElement>('[popover]');
		const toggleState = (state: string, isOn: boolean): void => {
			this.toggleState(state, isOn);
			// A mouse press under a hover keeps the readout up even when no value moves
			if (state === 'dragging') this.drawReadout();
		};
		const change = (reason: ValueReason): void => {
			this.dispatchEvent(new PzmValueEvent('change', reason));
		};

		if (bubble)
			this.#readout = { anchor: control, bubble: new Readout(bubble, this.readoutOptions()) };

		const reveal = createReveal(this, control, {
			changed: () => {
				this.#renderHold();
			},
			toggleState,
		});
		const gestures = new ValueGestures(
			{
				axis: this.#axis,
				change,
				doublePress: () => this.doublePress,
				entryId: `pzm-entry-${this.#instance}`,
				entryText: () => this.#entryText(),
				forwardNaming: (target, isNamed) => {
					this.forwardNaming(target, isNamed);
				},
				hasEntry: () => !isUnanchored && this.entry !== 'none',
				input: (next, reason) => this.input(next, reason),
				isDisabled: () => this.isDisabled(),
				isDragging: () => this.#held() !== undefined,
				parse: (text) => (this.#parseValue ?? this.notation.parse)(text),
				render: () => {
					this.render();
				},
				reveal,
				scrubChanged: () => {
					this.#renderHold();
				},
				scrubsKeyRepeat: () => this.scrubsKeyRepeat(),
				springTarget: () => this.springTarget(),
				tapTarget: () => this.tapTarget(),
				toggleState,
			},
			{ control, focus: this.focusTarget() },
			signal,
		);

		this.#reveal = reveal;
		this.#gestures = gestures;

		const drag = createValueDrag<DragGrab>({
			doublePress: gestures.doublePress,
			grab: (event) => {
				const travel = grab(event);

				return travel && lineGrab(travel, { axis: this.#axis, control });
			},
			input: (_grab, { value = NaN }) => {
				this.input(value, 'drag');
			},
			lift: (event, { isEngaged }) => {
				gestures.lift(event, isEngaged);
			},
			release: (_grab, moved) => {
				if (moved.length > 0) change('drag');
				gestures.springBack();
			},
			reveal,
			toggleState,
		});

		this.#pointer = {
			drag,
			presses: bindPresses(
				control,
				{ admit: (event) => gestures.admit(event), owners: [...this.pressOwners(), drag] },
				signal,
			),
		};
		control.addEventListener(
			'pointerup',
			(event) => {
				this.#hover?.lift(event);
			},
			{ signal },
		);
	}

	protected bindHover(
		control: HTMLElement,
		signal: AbortSignal,
		{ canShow = () => true, changed, place, valueAt }: HoverBinding,
	): void {
		this.#hover = bindHoverPreview(
			control,
			{
				canShow,
				changed: () => {
					changed?.();
					this.dispatchEvent(new Event('pzm-value-hover', { bubbles: true }));
					this.#announceReadout();
				},
				dismiss: () => {
					this.render();
				},
				isTaken: () => this.#isEditing() || this.#isRevealed(),
				show: () => {
					if (!this.readout) return;

					this.drawReadout();
					place?.();
				},
				valueAt,
			},
			signal,
		);
	}

	protected controlOrientation(): 'horizontal' | 'vertical' | undefined {
		return undefined;
	}

	protected controlRole(): 'slider' | 'spinbutton' {
		return 'slider';
	}

	protected override disabledChanged(): void {
		if (this.isDisabled()) this.#endHolds();
		this.render();
	}

	protected abstract draw(): void;

	protected drawReadout(): void {
		this.#announceReadout();

		const readout = this.#readout;
		if (!readout) return;

		const { isOpen, value } = this.#shown();

		readout.bubble.show({
			anchor: readout.anchor,
			isOpen: isOpen && (this.readout || this.#isEditing()),
			text: value === undefined ? undefined : this.#textFor(value),
		});
	}

	protected override focusTarget(): HTMLElement {
		return this.control;
	}

	protected input(next: number, reason: undefined | ValueReason): boolean {
		const previous = this.#model.value;

		if (this.#model.input(next)) this.render();
		if (this.#model.value === previous) return false;

		this.dispatchEvent(valueEvent('input', reason));

		return true;
	}

	protected isWrapping(): boolean {
		return false;
	}

	protected keyTarget(key: string, from: number): number | undefined {
		return this.#axis.keyTarget(key, from);
	}

	protected mapping(): ValueMapping {
		return this.#model.mapping();
	}

	protected originValue(): number {
		return this.origin ?? this.mapping().bounds[0];
	}

	protected presses(): PressArbiter | undefined {
		return this.#pointer?.presses;
	}

	protected pressOwners(): Array<PressOwner<unknown>> {
		return [];
	}

	protected proportionsChanged(): void {
		// Runs when every proportion moves, never per input
	}

	protected readoutOptions(): ReadoutOptions {
		return {};
	}

	protected readoutValue(): number {
		return this.#shown().value ?? this.#model.value;
	}

	protected render(): void {
		if (this.isBound()) this.#renderControl();
		this.#model.notify();
	}

	protected reset(): void {
		const value = this.numberAttribute('value', this.min);

		if (this.#isHeld()) {
			this.#writeHeld(value);
			return;
		}

		this.#model.respec(value, { forgetAsk: true });
		this.render();
	}

	protected restoreState(state: string): void {
		this.value = Number(state);
	}

	protected scrubChanged(): void {
		// Only a subclass draws a scrub
	}

	protected scrubsKeyRepeat(): boolean {
		return false;
	}

	protected scrubState(): ScrubState {
		const from = this.#scrubFrom();

		return {
			from,
			isRevealed: this.#isRevealed(),
			played: from === undefined ? this.#model.value : (this.#heldAt ?? from),
		};
	}

	protected spokenText(value: number): string | undefined {
		return (this.#formatSpokenValue ?? this.#formatValue ?? this.notation.speak)?.(value);
	}

	protected springTarget(): number | undefined {
		return undefined;
	}

	protected tapTarget(): number | undefined {
		return undefined;
	}

	protected upwardTravel(travelProperty: `--_pzm-${string}`): DragTravel {
		const styles = getComputedStyle(this.control);

		return {
			position: (event) => -event.clientY,
			travelPx: Math.max(1, readPxProperty(styles, travelProperty, fallbackTravelPx)),
		};
	}

	#announceReadout(): void {
		const shown = this.readoutShown;
		const announced = this.#readoutAnnounced;
		if (shown.isOpen === announced.isOpen && shown.value === announced.value) return;

		this.#readoutAnnounced = shown;
		this.dispatchEvent(new Event('pzm-readout', { bubbles: true }));
	}

	#endHolds(): void {
		this.#pointer?.presses.end();
		this.#gestures?.end();
	}

	#entryText(): string {
		const value = this.#model.value;

		if (this.#formatEntry) return this.#formatEntry(value);

		// The notation's own parser may not read a consumer's `formatValue`
		if (!this.#parseValue) return this.notation.format(value);

		const text = this.valueText;

		if (__DEV__ && !Number.isFinite(this.#parseValue(text))) {
			console.warn(
				`<${this.localName}> opens its entry with "${text}", which parseValue cannot read; set formatEntry`,
			);
		}

		return text;
	}

	#held(): Held<DragGrab> | undefined {
		const pointer = this.#pointer;

		return pointer?.presses.current(pointer.drag);
	}

	#isEditing(): boolean {
		return this.#gestures?.isEditing() === true;
	}

	#isHeld(): boolean {
		return this.#held() !== undefined || this.#gestures?.isHeld() === true;
	}

	#isRevealed(): boolean {
		return this.#reveal?.isRevealed === true;
	}

	// A press shows nothing new until reveal, so a double press never flashes it; one under a hover keeps it up
	#isShownHeld(): boolean {
		if (this.#isRevealed()) return true;

		const isMouseHeld = this.#held()?.isOutside === false && this.pointerType === 'mouse';

		return isMouseHeld && this.#hover?.pressedWhileShown() === true;
	}

	#renderAria(control: HTMLElement, orientation?: 'horizontal' | 'vertical'): void {
		this.writeFormValue(String(this.#model.value), String(this.#model.value));
		if (this.#isEditing()) {
			for (const name of roleAttributes) control.removeAttribute(name);
			this.forwardNaming(control, false);
			this.drawReadout();
			return;
		}

		writeAttribute(control, 'role', this.controlRole());
		writeSliderAria(control, {
			bounds: this.mapping().bounds,
			isDisabled: this.isDisabled(),
			orientation,
			spoken: this.#axis.spoken(),
			// The host is `display: contents`, so its tab stop is the control's
			tabStop: this.getAttribute('tabindex') === '-1' ? '-1' : '0',
		});
		this.forwardNaming(control, true);
		this.drawReadout();
	}

	#renderControl(): void {
		// A reveal or typed entry takes the readout from a hover
		if (this.#isEditing() || this.#isRevealed()) this.#hover?.clear();
		this.draw();
		this.toggleState(
			'at-origin',
			!this.isWrapping() && this.#model.value === this.mapping().snap(this.originValue()),
		);
		this.#renderAria(this.focusTarget(), this.controlOrientation());
	}

	#renderHold(): void {
		if (this.#scrubFrom() === undefined) this.#heldAt = undefined;
		this.#hover?.restore();
		this.drawReadout();
		this.scrubChanged();
	}

	#scrubFrom(): number | undefined {
		return this.#held()?.from.value ?? this.#gestures?.scrubFrom();
	}

	#shown(): ReadoutShown {
		if (this.#isEditing()) return { isOpen: true, value: undefined };

		const isHeld = this.#isShownHeld();
		const preview = isHeld ? undefined : this.#hover?.value();

		return {
			isOpen: isHeld || preview !== undefined,
			value: preview ?? this.#model.value,
		};
	}

	#textFor(value: number): string {
		return (this.#formatValue ?? this.notation.format)(value);
	}

	#writeHeld(next: number): void {
		if (this.#scrubFrom() === undefined) return;

		this.#heldAt = next;
		this.scrubChanged();
	}
}
