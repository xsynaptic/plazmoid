import { readMsProperty } from '#element/read-ms-property.ts';

const keyRevealMs = 1000;

const revealMs = 250;

interface RevealOptions {
	changed: () => void;
	toggleState: (state: 'revealed', isOn: boolean) => void;
}

export interface Reveal {
	concealKeys: () => void;
	engage: (isInside: boolean) => void;
	readonly isRevealed: boolean;
	press: () => void;
	release: () => void;
	revealKeys: () => void;
}

export function createReveal(
	element: HTMLElement,
	control: Element,
	{ changed, toggleState }: RevealOptions,
): Reveal {
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	let isHeld = false;
	let isPressed = false;
	let isRevealed = false;
	let keyTimer: ReturnType<typeof setTimeout> | undefined;

	const flip = (draw?: () => void): void => {
		const wasRevealed = isRevealed;

		isRevealed = isHeld || keyTimer !== undefined;
		if (isRevealed !== wasRevealed) toggleState('revealed', isRevealed);
		draw?.();
		if (isRevealed !== wasRevealed) {
			element.dispatchEvent(new Event('pzm-reveal', { bubbles: true }));
		}
	};
	const engage = (isInside: boolean): void => {
		clearTimeout(holdTimer);
		if (!isPressed || isInside === isHeld) return;

		isHeld = isInside;
		flip(changed);
	};
	const concealKeys = (): void => {
		if (keyTimer === undefined) return;

		clearTimeout(keyTimer);
		keyTimer = undefined;
		flip(changed);
	};

	return {
		concealKeys,
		engage,
		get isRevealed() {
			return isRevealed;
		},
		press: () => {
			const delayMs = readMsProperty(getComputedStyle(control), '--_pzm-reveal-delay', revealMs);

			isPressed = true;
			holdTimer = setTimeout(
				() => {
					engage(true);
				},
				Math.max(0, delayMs),
			);
		},
		release: () => {
			clearTimeout(holdTimer);
			isPressed = false;
			isHeld = false;
			flip(changed);
		},
		revealKeys: () => {
			clearTimeout(keyTimer);
			keyTimer = setTimeout(concealKeys, keyRevealMs);
			flip();
		},
	};
}
