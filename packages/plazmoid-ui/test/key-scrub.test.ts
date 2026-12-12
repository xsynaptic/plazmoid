import { expect, test } from 'vitest';

import type { KeyScrub } from '#lib/key-scrub.ts';

import { createKeyScrub } from '#lib/key-scrub.ts';
import { letGo } from '#lib/let-go.ts';

interface Mounted {
	connection: AbortController;
	ended: Array<[string, number]>;
	scrub: KeyScrub<string, number>;
}

function mountScrub(): Mounted {
	const connection = new AbortController();
	const ended: Array<[string, number]> = [];
	const scrub = createKeyScrub<string, number>(({ from, source }) => {
		ended.push([source, from]);
	}, connection.signal);

	return { connection, ended, scrub };
}

function keyEvent(type: 'keydown' | 'keyup', key: string): KeyboardEvent {
	return new KeyboardEvent(type, { key });
}

test('repeats of one key on one source are one scrub, from where the first began', () => {
	const { ended, scrub } = mountScrub();

	scrub.repeat(keyEvent('keydown', 'ArrowUp'), 'a', 10);
	scrub.repeat(keyEvent('keydown', 'ArrowUp'), 'a', 11);
	expect(scrub.current()).toMatchObject({ from: 10, source: 'a' });

	scrub.lift(keyEvent('keyup', 'ArrowUp'));
	expect(ended).toEqual([['a', 10]]);
	expect(scrub.current()).toBeUndefined();
});

test.each([
	['key', 'ArrowDown', 'a'],
	['source', 'ArrowUp', 'b'],
])('a different %s ends the scrub before the next one starts', (_case, key, source) => {
	const { ended, scrub } = mountScrub();

	scrub.repeat(keyEvent('keydown', 'ArrowUp'), 'a', 10);
	scrub.repeat(keyEvent('keydown', key), source, 14);

	expect(ended).toEqual([['a', 10]]);
	expect(scrub.current()).toMatchObject({ from: 14, source });
});

test('another key lifting leaves the scrub, and Meta lifting ends it', () => {
	const { ended, scrub } = mountScrub();

	scrub.repeat(keyEvent('keydown', 'ArrowUp'), 'a', 10);
	scrub.lift(keyEvent('keyup', 'Shift'));
	expect(ended).toEqual([]);

	scrub.lift(keyEvent('keyup', 'Meta'));
	expect(ended).toEqual([['a', 10]]);
});

test.each<[string, (mounted: Mounted) => void]>([
	[
		'a disconnect',
		({ connection }) => {
			connection.abort();
		},
	],
	[
		'a same-task reinsert',
		({ connection }) => {
			letGo(connection.signal);
		},
	],
])('%s ends the scrub once', (_case, finish) => {
	const mounted = mountScrub();

	mounted.scrub.repeat(keyEvent('keydown', 'End'), 'a', 3);
	finish(mounted);
	expect(mounted.ended).toEqual([['a', 3]]);

	finish(mounted);
	expect(mounted.ended).toHaveLength(1);
});
