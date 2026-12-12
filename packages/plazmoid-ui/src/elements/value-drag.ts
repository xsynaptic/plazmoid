import type { Reveal } from '#elements/reveal.ts';
import type { ValueAxis } from '#elements/value-axis.ts';
import type { DoublePress } from '#lib/double-press.ts';
import type { FieldAxis } from '#lib/field.ts';
import type { PressOwner } from '#lib/press-arbiter.ts';
import type { ValueModel } from '#lib/value-model.ts';

import { readPxProperty } from '#element/read-px-property.ts';
import { clampToLimit, dragThresholdPx, startDrag, stepDrag } from '#lib/drag-step.ts';

type DragPart = 'value' | FieldAxis;

export type DragValues = Partial<Record<DragPart, number | undefined>>;

interface Stepper {
	readonly isEngaged: boolean;
	step: (event: PointerEvent, isOutside: boolean) => DragValues;
}

export interface DragGrab {
	isKeptOnCancel?: boolean;
	jump?: DragValues;
	models: Partial<Record<DragPart, ValueModel>>;
	outside?: (event: PointerEvent) => boolean;
	stepper: (event: PointerEvent) => Stepper;
}

export interface Held<Grab> {
	event: PointerEvent;
	from: DragValues;
	grab: Grab;
	isOutside: boolean;
	isOver: boolean;
	stepper: Stepper | undefined;
}

export interface ValueDragOptions<Grab> {
	doublePress: DoublePress;
	grab: (event: PointerEvent) => Grab | undefined;
	input: (grab: Grab, next: DragValues) => void;
	lift: (event: PointerEvent, press: { isEngaged: boolean; target: EventTarget | null }) => void;
	release: (grab: Grab, moved: ReadonlyArray<DragPart>) => void;
	reveal: Reveal;
	toggleState: (state: 'cancelling' | 'dragging', isOn: boolean) => void;
}

const dragParts = ['value', 'x', 'y'] as const;

export function createValueDrag<Grab extends DragGrab>(
	options: ValueDragOptions<Grab>,
): PressOwner<Held<Grab>> {
	const { doublePress, input, reveal, toggleState } = options;
	const write = (held: Held<Grab>, next: DragValues, isBack: boolean): void => {
		if (!isBack) reveal.engage(!held.isOutside);
		if (held.isOver) return;

		input(held.grab, next);
		if (isBack) reveal.engage(true);
	};

	return {
		cancel: ({ from, grab }, by) => {
			if (by === 'abandon' || grab.isKeptOnCancel !== true) input(grab, from);
			doublePress.forget();
		},
		grab: (event) => {
			toggleState('dragging', true);

			const grab = options.grab(event);
			if (!grab) {
				toggleState('dragging', false);
				return;
			}

			const from = Object.fromEntries(dragParts.map((part) => [part, grab.models[part]?.value]));

			return { event, from, grab, isOutside: false, isOver: false, stepper: undefined };
		},
		lift: ({ event: { target }, stepper }, event) => {
			options.lift(event, { isEngaged: stepper?.isEngaged === true, target });
		},
		move: (held, event) => {
			const { from, grab, stepper } = held;
			if (!stepper) return;

			const isOutside = grab.outside?.(event) === true;
			const hasCrossed = isOutside !== held.isOutside;
			const next = stepper.step(event, isOutside);

			held.isOutside = isOutside;
			if (!stepper.isEngaged) return;

			const isBack = hasCrossed && !isOutside;

			if (hasCrossed) toggleState('cancelling', isOutside);
			write(held, isOutside ? from : next, isBack);
		},
		release: (held) => {
			const { from, grab } = held;

			held.isOver = true;
			toggleState('dragging', false);
			reveal.release();
			toggleState('cancelling', false);
			options.release(
				grab,
				dragParts.filter((part) => grab.models[part]?.value !== from[part]),
			);
		},
		start: (held) => {
			const { event, grab } = held;

			if (grab.jump) input(grab, grab.jump);
			if (held.isOver) return;

			toggleState('dragging', true);
			held.stepper = grab.stepper(event);
			reveal.press();
		},
	};
}

export interface DragTravel {
	fromProportion?: number;
	position: (event: PointerEvent) => number;
	travelPx: number;
}

export interface LineTravel extends DragTravel {
	isKeptOnCancel?: boolean;
	jump?: number;
	outside?: (event: PointerEvent) => boolean;
}

const detentZonePx = 8;

export function lineGrab(
	{ jump, ...travel }: LineTravel,
	{ axis, control }: { axis: ValueAxis; control: HTMLElement },
): DragGrab {
	const { fromProportion, position, travelPx } = travel;
	const { model } = axis;
	const detentZone = (): number =>
		readPxProperty(getComputedStyle(control), '--_pzm-detent-zone', detentZonePx) / travelPx;

	return {
		...travel,
		...(jump === undefined ? {} : { jump: { value: jump } }),
		models: { value: model },
		stepper: (event) => {
			const detent = axis.detent();
			let state = startDrag(model.mapping(), {
				...(detent === undefined ? {} : { detent: { value: detent, zone: detentZone() } }),
				from: model.value,
				position: position(event),
				proportion: fromProportion ?? model.mapping().proportionOf(model.value),
				thresholdPx: dragThresholdPx(event.pointerType),
				travelPx,
			});

			return {
				get isEngaged() {
					return state.isEngaged;
				},
				step: (move, isOutside) => {
					const mapping = model.mapping();
					const step = stepDrag(mapping, state, {
						isFine: move.shiftKey,
						isOutside,
						position: position(move),
					});

					state = clampToLimit(mapping, step.state, model.limit());

					return { value: step.value };
				},
			};
		},
	};
}
