import { fc, test } from '@fast-check/vitest';
import { afterEach, describe, expect, vi } from 'vitest';

import { keyedChildren } from '#element/keyed-children.ts';

function renderList() {
	const list = document.createElement('ul');
	const created: Array<string> = [];
	const removed: Array<string> = [];
	const reconcile = keyedChildren<string, { key: string; node: HTMLLIElement }>(list, {
		create: (item) => {
			const node = document.createElement('li');

			node.tabIndex = -1;
			created.push(item);

			return { key: item, node };
		},
		key: (item) => item,
		remove: ({ key }) => {
			removed.push(key);
		},
		update: ({ node }, item) => {
			node.textContent = item;
		},
	});

	document.body.append(list);

	return { created, list, reconcile, removed };
}

// As Chrome's does, it refuses a node that is not yet in the document
function stubMoveBefore(list: HTMLElement) {
	const moveBefore = vi.fn((node: Element, child: Element | null) => {
		if (!node.isConnected) throw new DOMException('Not connected', 'HierarchyRequestError');

		if (child) child.before(node);
		else list.append(node);
	});

	Object.assign(list, { moveBefore });

	return moveBefore;
}

function rowsOf(list: HTMLElement): Array<HTMLLIElement> {
	return [...list.querySelectorAll('li')];
}

const smallKeyPool = ['a', 'b', 'c', 'd', 'e'];

const uniqueKeysStampedByTheQueue = fc.uniqueArray(fc.constantFrom(...smallKeyPool), {
	maxLength: smallKeyPool.length,
});

const reconcileSteps = fc.array(
	fc.record(
		{ focusIndex: fc.nat({ max: smallKeyPool.length - 1 }), items: uniqueKeysStampedByTheQueue },
		{ noNullPrototype: true },
	),
	{ maxLength: 40, minLength: 1, size: 'max' },
);

const singleMoves = fc.integer({ max: 12, min: 2 }).chain((length) =>
	fc.record(
		{
			from: fc.nat({ max: length - 1 }),
			length: fc.constant(length),
			to: fc.nat({ max: length - 1 }),
		},
		{ noNullPrototype: true },
	),
);

afterEach(() => {
	document.body.replaceChildren();
});

describe('keyedChildren', () => {
	test('keeps each node through a reorder, creating and removing only what changed', () => {
		const { created, list, reconcile } = renderList();

		reconcile(['a', 'b', 'c']);

		const [a, b] = rowsOf(list);

		reconcile(['b', 'd', 'a']);

		const rows = rowsOf(list);

		expect(rows.map((row) => row.textContent)).toStrictEqual(['b', 'd', 'a']);
		expect(rows[0]).toBe(b);
		expect(rows[2]).toBe(a);
		expect(created).toStrictEqual(['a', 'b', 'c', 'd']);
	});

	test('moves a node already in the document with moveBefore, and inserts a new one', () => {
		const { list, reconcile } = renderList();

		reconcile(['a', 'b']);

		const moveBefore = stubMoveBefore(list);

		reconcile(['c', 'b', 'a']);

		const [, b, a] = rowsOf(list);

		expect(rowsOf(list).map((row) => row.textContent)).toStrictEqual(['c', 'b', 'a']);
		expect(moveBefore).toHaveBeenCalledOnce();
		expect(moveBefore).toHaveBeenCalledWith(b, a);
	});

	test.prop([singleMoves])(
		'moves only the node a single move displaces, whichever way it goes',
		({ from, length, to }) => {
			const { list, reconcile } = renderList();
			const keys = Array.from({ length }, (_, index) => String(index));
			const moved = keys.toSpliced(from, 1).toSpliced(to, 0, keys[from] ?? '');

			reconcile(keys);

			const moveBefore = stubMoveBefore(list);

			reconcile(moved);

			expect(rowsOf(list).map((row) => row.textContent)).toStrictEqual(moved);
			expect(moveBefore.mock.calls.length).toBe(from === to ? 0 : 1);

			document.body.replaceChildren();
		},
	);

	test.prop([reconcileSteps, fc.boolean()])(
		'matches the items in order after every reconcile, keeping each surviving node and its focus and ending each one dropped',
		(steps, hasMoveBefore) => {
			const { list, reconcile, removed } = renderList();

			if (hasMoveBefore) stubMoveBefore(list);

			for (const { focusIndex, items } of steps) {
				const before = new Map(rowsOf(list).map((row) => [row.textContent, row] as const));
				const focused = rowsOf(list)[focusIndex];

				focused?.focus();
				removed.length = 0;
				reconcile(items);

				expect(new Set(removed)).toStrictEqual(
					new Set([...before.keys()].filter((key) => !items.includes(key))),
				);

				const rows = rowsOf(list);

				expect(rows.map((row) => row.textContent)).toStrictEqual(items);

				for (const row of rows) {
					const previous = before.get(row.textContent);

					if (previous) expect(row).toBe(previous);
				}

				if (focused && items.includes(focused.textContent)) {
					expect(document.activeElement).toBe(focused);
				}
			}

			document.body.replaceChildren();
		},
	);
});
