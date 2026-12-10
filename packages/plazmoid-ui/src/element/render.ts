type Children<
	Child,
	Count extends number,
	Found extends Array<Child> = [],
> = Found['length'] extends Count ? Found : Children<Child, Count, [...Found, Child]>;

export interface MirrorSlots {
	kept: HTMLSlotElement;
	shown: HTMLSlotElement;
}

// Checked against the root it promises, so a template typo fails at the first clone rather than as a null later
export function template<Root extends Element>(html: string, root: new () => Root): () => Root {
	const parsed = document.createElement('template');

	parsed.innerHTML = html;

	return () => {
		const clone = document.importNode(parsed.content, true).firstElementChild;
		if (!(clone instanceof root)) throw new TypeError(`A template's root is not a ${root.name}`);

		return clone;
	};
}

export function requireChild<Child extends Element>(
	root: Element,
	selector: string,
	child: new () => Child,
): Child {
	const found = root.querySelector(selector);
	if (!(found instanceof child)) throw new TypeError(`A template is missing its ${selector}`);

	return found;
}

// eslint-disable-next-line max-params -- root, selector, count and class read left to right like `requireChild`
export function requireChildren<Child extends Element, Count extends number>(
	root: Element,
	selector: string,
	count: Count,
	child: new () => Child,
): Children<Child, Count> {
	const found = [...root.querySelectorAll(selector)];

	if (found.length !== count || found.some((element) => !(element instanceof child))) {
		throw new Error(`A template is missing one of its ${String(count)} ${selector}`);
	}

	return found as Children<Child, Count>;
}

export function placeChildren(parent: Element, children: Array<Node>): void {
	const dropped = [...parent.childNodes].filter((child) => !children.includes(child));

	for (const child of dropped) child.remove();
	for (const [index, child] of children.entries()) {
		const current = parent.childNodes[index];

		// A node taken out and put back restarts its animations
		if (current === child) continue;

		if (current) current.before(child);
		else parent.append(child);
	}
}

// An id resolves to the first element in the tree that carries it, and paints nothing when that one has no box
export function attachSlots(host: HTMLElement): MirrorSlots {
	const shown = document.createElement('slot');
	const kept = document.createElement('slot');

	kept.style.cssText =
		'position: absolute; display: block; inline-size: 0; block-size: 0; overflow: hidden; visibility: hidden';
	host.attachShadow({ mode: 'open', slotAssignment: 'manual' }).append(shown, kept);

	return { kept, shown };
}
