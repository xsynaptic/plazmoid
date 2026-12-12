import type { ValueMapping, ValueSpec } from '#lib/value-mapping.ts';
import type { ValueModel } from '#lib/value-model.ts';

import { numberAttribute } from '#element/number-attribute.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { trimFloat } from '#lib/math.ts';
import { createValueModel } from '#lib/value-model.ts';

type AxisPrefix = '' | 'x-' | 'y-';

type Speak = (value: number) => string;

interface AxisOptions {
	isWrapping?: () => boolean;
	speak: () => Speak | undefined;
	stops?: () => Partial<Pick<ValueSpec, 'detent' | 'isNotched' | 'positions'>>;
}

interface Spoken {
	now: number;
	text: string | undefined;
}

export interface ValueAxis {
	default: () => number | undefined;
	detent: () => number | undefined;
	keyTarget: (key: string, from?: number) => number | undefined;
	readonly model: ValueModel;
	spoken: () => Spoken;
}

interface SliderAria {
	bounds: ValueMapping['bounds'];
	isDisabled: boolean;
	isHidden?: boolean;
	orientation?: 'horizontal' | 'vertical' | undefined;
	spoken: Spoken;
	tabStop: '0' | '-1';
}

export function axisAttributes(prefix: AxisPrefix): Array<string> {
	return ['default', 'key-step', 'max', 'midpoint', 'min', 'spoken-step', 'step', 'taper'].map(
		(name) => `${prefix}${name}`,
	);
}

export function valueAxis(
	element: HTMLElement,
	prefix: AxisPrefix,
	{ isWrapping, speak, stops }: AxisOptions,
): ValueAxis {
	const read = (name: string): number | undefined => numberAttribute(element, `${prefix}${name}`);
	const model = createValueModel(() => {
		const midpoint = read('midpoint');

		return {
			isNotched: false,
			...stops?.(),
			isWrapping: isWrapping?.() === true,
			max: read('max') ?? 100,
			...(midpoint === undefined ? {} : { midpoint }),
			min: read('min') ?? 0,
			step: read('step') ?? 1,
			taper: element.getAttribute(`${prefix}taper`) === 'log' ? 'log' : 'linear',
		};
	});
	let said: (Spoken & { format: Speak | undefined }) | undefined;

	const spokenNow = (): number => {
		const step = read('spoken-step') ?? 0;

		return step > 0 ? trimFloat(Math.round(model.value / step) * step) : model.value;
	};

	return {
		default: () => read('default'),
		detent: () => stops?.().detent,
		keyTarget: (key, from = model.value) => model.mapping().keyTarget(key, from, read('key-step')),
		model,
		spoken: () => {
			const format = speak();
			const now = spokenNow();

			if (said?.format !== format || said?.now !== now) said = { format, now, text: format?.(now) };

			return said;
		},
	};
}

export function writeSliderAria(
	part: HTMLElement,
	{ bounds, isDisabled, isHidden, orientation, spoken, tabStop }: SliderAria,
): void {
	const [low, high] = bounds;

	writeAttribute(part, 'aria-valuemin', String(low));
	writeAttribute(part, 'aria-valuemax', String(high));
	writeAttribute(part, 'aria-valuenow', String(spoken.now));
	writeAttribute(part, 'aria-valuetext', spoken.text);
	writeAttribute(part, 'aria-orientation', orientation);
	writeAttribute(part, 'aria-hidden', isHidden === true ? 'true' : undefined);
	writeAttribute(part, 'aria-disabled', isDisabled ? 'true' : undefined);
	writeAttribute(part, 'tabindex', isDisabled ? undefined : tabStop);
}
