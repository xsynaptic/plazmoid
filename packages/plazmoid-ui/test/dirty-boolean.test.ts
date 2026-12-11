import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';

import type { DirtyBoolean } from '#lib/dirty-boolean.ts';

import { dirtyBoolean } from '#lib/dirty-boolean.ts';

type Step =
	| { isPresent: boolean; kind: 'attribute' }
	| { isPresent: boolean; kind: 'other-attribute' }
	| { kind: 'property'; value: boolean }
	| { kind: 'reset' };

const step = fc.oneof(
	fc.boolean().map((isPresent): Step => ({ isPresent, kind: 'attribute' })),
	fc.boolean().map((isPresent): Step => ({ isPresent, kind: 'other-attribute' })),
	fc.boolean().map((value): Step => ({ kind: 'property', value })),
	fc.constant<Step>({ kind: 'reset' }),
);

function isExpectedOn(steps: Array<Step>, isPresent: boolean): boolean {
	for (const each of steps.toReversed()) {
		if (each.kind === 'property') return each.value;
		if (each.kind !== 'other-attribute') return isPresent;
	}

	return isPresent;
}

function apply(element: Element, pressed: DirtyBoolean, each: Step): void {
	switch (each.kind) {
		case 'attribute': {
			element.toggleAttribute('pressed', each.isPresent);
			pressed.attributeChanged();
			break;
		}
		case 'other-attribute': {
			element.toggleAttribute('hidden', each.isPresent);
			break;
		}
		case 'property': {
			pressed.set(each.value);
			break;
		}
		case 'reset': {
			pressed.reset();
			break;
		}
	}
}

test.prop([fc.boolean(), fc.array(step, { maxLength: 30 })])(
	'the value is the latest property write since the attribute last changed or the form reset, and the attribute otherwise',
	(isInitiallyPresent, steps) => {
		const element = document.createElement('div');

		element.toggleAttribute('pressed', isInitiallyPresent);

		const pressed = dirtyBoolean(element, 'pressed');

		for (const [index, each] of steps.entries()) {
			apply(element, pressed, each);
			expect(pressed.isOn).toBe(
				isExpectedOn(steps.slice(0, index + 1), element.hasAttribute('pressed')),
			);
		}
	},
);
