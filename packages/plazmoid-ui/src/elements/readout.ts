import type { Point } from '#lib/marker-band.ts';

import { requireChild } from '#element/render.ts';
import { writeText } from '#element/write-text.ts';

interface ReadoutView {
	anchor: HTMLElement;
	isOpen: boolean;
	text: string | undefined;
}

interface ReadoutDrawing {
	of: ReadonlyArray<unknown>;
	write: (element: HTMLElement) => void;
}

export interface ReadoutOptions {
	corner?: () => Point;
	drawing?: () => ReadoutDrawing | undefined;
	place?: () => { isAbove: boolean };
}

// Without anchor positioning the bubble opens away from its control
export const isUnanchored = !CSS.supports('anchor-name', '--a');

const isInPlace = typeof HTMLElement.prototype.togglePopover !== 'function';

let readoutCount = 0;

function insetFrom(corner: Point, isAbove: boolean): string {
	const { x, y } = isInPlace ? { x: 0, y: 0 } : corner;

	return isAbove
		? `auto auto calc(100% - ${String(y)}px) ${String(x)}px`
		: `${String(y)}px auto auto ${String(x)}px`;
}

export class Readout {
	#anchor: HTMLElement | undefined;

	readonly #bubble: HTMLElement;

	#drawn: ReadonlyArray<unknown> | undefined;

	readonly #name = `--pzm-readout-${String((readoutCount += 1))}`;

	readonly #options: ReadoutOptions;

	readonly #text: HTMLElement;

	constructor(bubble: HTMLElement, options: ReadoutOptions = {}) {
		this.#bubble = bubble;
		this.#options = options;
		this.#text = requireChild(bubble, 'span', HTMLElement);
		if (!isUnanchored) bubble.style.setProperty('position-anchor', this.#name);
	}

	close(): void {
		this.#toggle(false);
	}

	show({ anchor, isOpen, text }: ReadoutView): void {
		const corner = isOpen && isUnanchored ? this.#options.corner?.() : undefined;

		this.#follow(anchor);
		if (!isOpen) this.#drawn = undefined;
		this.#text.hidden = text === undefined;

		const isShown = isOpen && (text === undefined || this.#hasDrawn(text));

		if (isShown) this.#place(corner);
		this.#toggle(isShown);
	}

	#follow(anchor: HTMLElement): void {
		if (isUnanchored || anchor === this.#anchor) return;

		this.#anchor?.style.removeProperty('anchor-name');
		anchor.style.setProperty('anchor-name', this.#name);
		this.#anchor = anchor;
	}

	#hasDrawn(text: string): boolean {
		const drawing = this.#options.drawing?.();

		if (!drawing) {
			this.#drawn = undefined;
			if (text !== '') writeText(this.#text, text);

			return text !== '';
		}

		const drawn = this.#drawn;

		if (!drawn || drawing.of.some((entry, index) => entry !== drawn[index])) {
			this.#drawn = drawing.of;
			drawing.write(this.#text);
		}

		return this.#text.textContent !== '';
	}

	#place(corner: Point | undefined): void {
		const isAbove = this.#options.place?.().isAbove ?? true;

		if (corner) this.#bubble.style.inset = insetFrom(corner, isAbove);
	}

	#toggle(isOpen: boolean): void {
		if (!this.#bubble.isConnected || (isUnanchored && !this.#options.corner)) return;

		if (isInPlace) this.#bubble.toggleAttribute('data-pzm-open', isOpen);
		else this.#bubble.togglePopover(isOpen);
	}
}
