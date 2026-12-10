import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';

import { splitCommaList } from '#element/comma-list.ts';

const space = fc.stringMatching(/^[\t\n ]{0,3}$/);
const word = fc.stringMatching(/^[\d#%.a-z-]{1,8}$/);
const { item } = fc.letrec<{ call: string; item: string }>((tie) => ({
	call: fc
		.tuple(
			word,
			fc.array(tie('item'), { maxLength: 4 }),
			fc.array(space, { maxLength: 5, minLength: 5 }),
		)
		.map(
			([name, args, gaps]) =>
				`${name}(${args.map((argument, index) => `${gaps[index] ?? ''}${argument}`).join(',')})`,
		),
	item: fc.oneof({ depthSize: 'small' }, word, tie('call')),
}));

test.prop([fc.array(fc.tuple(space, item, space), { minLength: 1 })])(
	'a list joined on commas splits back into its items, however each is spaced',
	(entries) => {
		const text = entries.map(([before, entry, after]) => `${before}${entry}${after}`).join(',');

		expect(splitCommaList(text)).toEqual(entries.map(([, entry]) => entry));
	},
);

test.prop([space])('a blank list has no items', (text) => {
	expect(splitCommaList(text)).toEqual([]);
});
