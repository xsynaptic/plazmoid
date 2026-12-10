// A computed colour such as `rgb(1, 2, 3)` holds commas of its own
export function splitCommaList(text: string): Array<string> {
	const items: Array<string> = [];
	let depth = 0;
	let start = 0;

	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];

		if (character === '(') depth += 1;
		else if (character === ')') depth -= 1;
		else if (character === ',' && depth === 0) {
			items.push(text.slice(start, index));
			start = index + 1;
		}
	}
	items.push(text.slice(start));

	return items.map((item) => item.trim()).filter(Boolean);
}
