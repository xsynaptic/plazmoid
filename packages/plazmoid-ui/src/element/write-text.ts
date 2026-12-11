// A childList mutation restyles the whole subtree under any `:has()` rule outside the subject position, and writing a kept text node's `.data` is a characterData one, which does not
// Text to or from empty goes through `textContent`, so `:empty` keeps matching
export function writeText(element: Element, text: string): void {
	const node = element.firstChild;

	if (text !== '' && node instanceof Text && node.nextSibling === null && node.data !== '') {
		if (node.data !== text) node.data = text;
		return;
	}

	if (element.textContent !== text) element.textContent = text;
}
