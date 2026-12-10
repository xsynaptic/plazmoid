import { expect, test } from 'vitest';

import { readMsList, readMsProperty } from '#element/read-ms-property.ts';

function stylesOf(value: string): CSSStyleDeclaration {
	const element = document.createElement('div');

	element.style.setProperty('--_pzm-test-delay', value);

	return element.style;
}

test.each([
	['150ms', 150],
	['0.15s', 150],
	[' 2s', 2000],
	['0s', 0],
])('a computed time of %s reads as %d milliseconds', (value, expected) => {
	expect(readMsProperty(stylesOf(value), '--_pzm-test-delay', 250)).toBeCloseTo(expected, 9);
});

test('a property that holds no time falls back', () => {
	expect(readMsProperty(stylesOf(''), '--_pzm-test-delay', 250)).toBe(250);
});

test('a list of times reads each in milliseconds, whatever unit each computed to', () => {
	expect(readMsList(stylesOf('2s 45ms'), '--_pzm-test-delay')).toEqual([2000, 45]);
	expect(readMsList(stylesOf(' 0.06s '), '--_pzm-test-delay')).toEqual([60]);
	expect(readMsList(stylesOf(''), '--_pzm-test-delay')).toEqual([]);
});
