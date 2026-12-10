import { describe, expect, test } from 'vitest';

import { writeText } from '#element/write-text.ts';

function spanWith(text: string): HTMLSpanElement {
	const span = document.createElement('span');

	span.textContent = text;

	return span;
}

describe('writeText', () => {
	test('writes through the text node already there, leaving the children alone', () => {
		const clock = spanWith('0:01');
		const node = clock.firstChild;

		writeText(clock, '0:02');

		expect(clock.firstChild).toBe(node);
		expect(clock.childNodes).toHaveLength(1);
		expect(clock.textContent).toBe('0:02');
	});

	test('leaves an element with nothing in it, so `:empty` matches, and fills it again', () => {
		const artist = spanWith('Forest Signal');

		writeText(artist, '');

		expect(artist.matches(':empty')).toBe(true);

		writeText(artist, 'Night Garden');

		expect(artist.textContent).toBe('Night Garden');
	});
});
