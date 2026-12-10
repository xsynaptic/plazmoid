import type { Milliseconds } from '#lib/units.ts';

// Registered `<time>` properties only; engines differ on whether one computes to s or ms
function msOf(text: string): Milliseconds | undefined {
	// eslint-disable-next-line unicorn/prefer-number-coercion -- parsing has to stop at the unit
	const parsed = Number.parseFloat(text);
	if (!Number.isFinite(parsed)) return undefined;

	return text.endsWith('ms') ? parsed : parsed * 1000;
}

export function readMsProperty(
	styles: CSSStyleDeclaration,
	property: string,
	fallback: Milliseconds,
): Milliseconds {
	return msOf(styles.getPropertyValue(property).trim()) ?? fallback;
}

export function readMsList(styles: CSSStyleDeclaration, property: string): Array<Milliseconds> {
	return styles
		.getPropertyValue(property)
		.trim()
		.split(/\s+/)
		.flatMap((text) => {
			const ms = msOf(text);

			return ms === undefined ? [] : [ms];
		});
}
