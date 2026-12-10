export interface KeyedChildren<Item, Child extends { node: Element }> {
	create: (item: Item) => Child;
	key: (item: Item) => string;
	remove?: (child: Child) => void;
	update: (child: Child, item: Item) => void;
}

interface MovableParent extends Element {
	moveBefore: (node: Node, child: Node | null) => void;
}

// A node keeps its identity across a reorder, so what it holds (focus, a pointer capture) goes with it
export function keyedChildren<Item, Child extends { node: Element }>(
	parent: Element,
	children: KeyedChildren<Item, Child>,
): (items: ReadonlyArray<Item>) => void {
	let current = new Map<string, Child>();

	return (items) => {
		const next = new Map<string, Child>();

		for (const item of items) {
			const key = children.key(item);
			const child = current.get(key) ?? children.create(item);

			children.update(child, item);
			next.set(key, child);
		}

		for (const [key, child] of current) {
			if (next.has(key)) continue;

			child.node.remove();
			children.remove?.(child);
		}

		current = next;
		placeInOrder(
			parent,
			[...next.values()].map((child) => child.node),
		);
	};
}

function canMoveBefore(parent: Element): parent is MovableParent {
	return 'moveBefore' in parent && parent.isConnected;
}

function place(parent: Element, node: Element, reference: Element | null): void {
	// `moveBefore` throws for a node not yet in the document
	if (node.isConnected && canMoveBefore(parent)) parent.moveBefore(node, reference);
	else if (reference) reference.before(node);
	else parent.append(node);
}

// Without `moveBefore` a move is a removal and a reinsertion, which blurs a focused node it moves
// The parent holds only the keyed nodes, so the last one ends the list
function placeInOrder(parent: Element, nodes: ReadonlyArray<Element>): void {
	const focused = document.activeElement;
	const positions = new Map([...parent.children].map((child, index) => [child, index]));
	const kept = longestOrderedRun(nodes.map((node) => positions.get(node)));
	// eslint-disable-next-line unicorn/no-null -- `moveBefore` appends at null
	let reference: Element | null = null;

	for (let index = nodes.length - 1; index >= 0; index--) {
		const node = nodes[index];
		if (!node) continue;

		if (!kept.has(index)) place(parent, node, reference);
		reference = node;
	}

	if (!(focused instanceof HTMLElement) || focused === document.activeElement) return;
	if (parent.contains(focused)) focused.focus();
}

interface RunEnd {
	index: number;
	position: number;
}

// Only the nodes outside the longest run already in order move
function longestOrderedRun(positions: ReadonlyArray<number | undefined>): Set<number> {
	const ends: Array<RunEnd> = [];
	const previous = new Map<number, number>();

	for (const [index, position] of positions.entries()) {
		if (position === undefined) continue;

		const length = runsEndingBelow(ends, position);
		const before = ends[length - 1];

		if (before) previous.set(index, before.index);
		ends[length] = { index, position };
	}

	const kept = new Set<number>();

	for (let index = ends.at(-1)?.index; index !== undefined; index = previous.get(index)) {
		kept.add(index);
	}

	return kept;
}

function runsEndingBelow(ends: ReadonlyArray<RunEnd>, position: number): number {
	let low = 0;
	let high = ends.length;

	while (low < high) {
		const middle = Math.floor((low + high) / 2);

		if ((ends[middle]?.position ?? position) < position) low = middle + 1;
		else high = middle;
	}

	return low;
}
