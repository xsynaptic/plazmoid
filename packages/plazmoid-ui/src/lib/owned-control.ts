import { appendOnce } from '#element/append-once.ts';
import { writeAttribute } from '#element/write-attribute.ts';

declare const __DEV__: boolean;

const checkedChildren = new WeakSet<object>();

function isContent(child: Node): boolean {
	if (child instanceof Element) return true;

	return child instanceof Text && child.data.trim() !== '';
}

export function checkChildren(host: HTMLElement, undocumented: Array<Node>): void {
	if (!__DEV__ || checkedChildren.has(host.constructor)) return;

	const found = undocumented.find((child) => isContent(child));
	if (!found) return;

	checkedChildren.add(host.constructor);
	console.warn(
		`<${host.localName}> uses only the children it documents, so the ${
			found instanceof Element ? `<${found.localName}>` : 'text'
		} inside it is unsupported`,
	);
}

export const hostWatch: MutationObserverInit = {
	attributeFilter: ['data-pzm-element'],
	childList: true,
};

export function attachControl(host: HTMLElement, control: Element): void {
	const [hook = ''] = control.classList;

	appendOnce(host, control);
	writeAttribute(host, 'data-pzm-element', hook.replace(/^pzm-/, ''));
}
