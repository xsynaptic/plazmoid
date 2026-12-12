import type { Reveal } from '#elements/reveal.ts';
import type { DragGrab, Held, ValueDragOptions } from '#elements/value-drag.ts';
import type { FieldAxis, FieldPoint } from '#lib/field.ts';
import type { PressOwner } from '#lib/press-arbiter.ts';
import type { ValueModel } from '#lib/value-model.ts';

import { createReveal } from '#elements/reveal.ts';
import { createValueDrag } from '#elements/value-drag.ts';
import { createDoublePress } from '#lib/double-press.ts';
import { dragThresholdPx } from '#lib/drag-step.ts';
import { pointerMove, pointerPosition, startFieldDrag, stepFieldDrag } from '#lib/field.ts';

interface AxisTravel {
	fromProportion?: number;
	model: ValueModel;
	travelPx: number;
}

export type FieldTravel = Partial<Record<FieldAxis, AxisTravel>>;

function startAxis(travel: AxisTravel | undefined) {
	if (!travel) return;

	const { fromProportion, model, travelPx } = travel;
	const mapping = model.mapping();
	const proportion = fromProportion ?? mapping.proportionOf(model.value);

	return { from: model.value, mapping, proportion, travelPx };
}

export function fieldGrab({ x, y }: FieldTravel, isFlipped = false): DragGrab {
	const flip = <Point extends FieldPoint>(point: Point): Point =>
		isFlipped ? { ...point, y: -point.y } : point;

	return {
		models: { ...(x ? { x: x.model } : {}), ...(y ? { y: y.model } : {}) },
		stepper: (event) => {
			let state = startFieldDrag({
				position: flip(pointerPosition(event)),
				thresholdPx: dragThresholdPx(event.pointerType),
				x: startAxis(x),
				y: startAxis(y),
			});

			return {
				get isEngaged() {
					return state.isEngaged;
				},
				step: (move) => {
					const step = stepFieldDrag(
						{ x: x?.model.mapping(), y: y?.model.mapping() },
						state,
						flip(pointerMove(move)),
					);

					state = step.state;

					return { x: step.x, y: step.y };
				},
			};
		},
	};
}

interface FieldDragOptions<Grab> extends Omit<
	ValueDragOptions<Grab>,
	'doublePress' | 'lift' | 'reveal' | 'toggleState'
> {
	changed: () => void;
	control: HTMLElement;
	doublePressed: (target: EventTarget | null) => void;
	toggleState: (state: string, isOn: boolean) => void;
}

export interface FieldDrag<Grab> {
	drag: PressOwner<Held<Grab>>;
	reveal: Reveal;
}

export function createFieldDrag<Grab extends DragGrab>(
	element: HTMLElement,
	{ changed, control, doublePressed, ...options }: FieldDragOptions<Grab>,
): FieldDrag<Grab> {
	const doublePress = createDoublePress();
	const reveal = createReveal(element, control, { changed, toggleState: options.toggleState });
	const drag = createValueDrag<Grab>({
		...options,
		doublePress,
		lift: (event, { target }) => {
			if (doublePress.press(event)) doublePressed(target);
		},
		reveal,
	});

	return { drag, reveal };
}
