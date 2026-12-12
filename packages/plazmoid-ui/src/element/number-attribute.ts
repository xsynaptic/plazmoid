import { toNumber } from '#lib/math.ts';

export function numberAttribute(element: Element, name: string): number | undefined {
	const value = toNumber(element.getAttribute(name));

	return Number.isFinite(value) ? value : undefined;
}
