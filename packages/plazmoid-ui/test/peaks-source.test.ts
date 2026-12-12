import { expect, test } from 'vitest';

import { staticPeaks } from '#lib/peaks-source.ts';

test('a static source lists each pending span that overlaps the window whole, in order, and fetches nothing', () => {
	const source = staticPeaks({
		pending: [
			[60, 90],
			[0, 20],
			[30, 50],
		],
	});

	expect(source.pending(10, 45)).toEqual([
		[0, 20],
		[30, 50],
	]);
	expect(source.pending(20, 30)).toEqual([]);
	expect(source.request(0, 90)).toEqual([]);
});
