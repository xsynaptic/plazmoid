import type { PressOwner } from '#lib/press-arbiter.ts';

interface RepeatHandlers {
	press: (event: PointerEvent) => boolean;
	release: () => void;
	step: (steps: number) => boolean;
}

interface RepeatHold {
	isOver: boolean;
	timer: ReturnType<typeof setTimeout> | undefined;
}

const repeatDelayMs = 400;
const repeatEveryMs = 120;

const paces = [
	[0, 1],
	[1200, 2],
	[2400, 4],
	[3600, 8],
] as const;

function repeatMultiplier(heldMs: number): number {
	const [, steps] = paces.findLast(([fromMs]) => heldMs >= fromMs) ?? paces[0];

	return steps;
}

export function repeatPress(
	part: HTMLElement,
	handlers: RepeatHandlers,
	signal: AbortSignal,
): PressOwner<RepeatHold> {
	const repeatAfter = (hold: RepeatHold, delayMs: number, heldMs: number): void => {
		if (hold.isOver) return;

		hold.timer = setTimeout(() => {
			if (handlers.step(repeatMultiplier(heldMs))) {
				repeatAfter(hold, repeatEveryMs, heldMs + repeatEveryMs);
			}
		}, delayMs);
	};

	// A long touch would open the callout or the menu over a hold
	part.addEventListener(
		'contextmenu',
		(event) => {
			event.preventDefault();
		},
		{ signal },
	);

	return {
		grab: (event) => (handlers.press(event) ? { isOver: false, timer: undefined } : undefined),
		owns: ({ target }) => target instanceof Node && part.contains(target),
		release: (hold) => {
			hold.isOver = true;
			clearTimeout(hold.timer);
			handlers.release();
		},
		// Not in `grab`, so a step whose `input` disables the control finds a registered hold to end
		start: (hold) => {
			if (handlers.step(1)) repeatAfter(hold, repeatDelayMs, repeatDelayMs);
		},
	};
}
