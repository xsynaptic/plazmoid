import { onLetGo } from '#lib/let-go.ts';
import { capturePointer } from '#lib/pointer.ts';

declare const __DEV__: boolean;

// Methods, because their parameters are bivariant and a typed owner then fits a list of `unknown` ones
export interface PressOwner<Press> {
	cancel?(press: Press, by: 'abandon' | 'pointer'): void;
	grab(event: PointerEvent): Press | undefined;
	// Capturing on press would swallow a click on a link inside the target
	readonly isCaptureLate?: boolean;
	lift?(press: Press, event: PointerEvent): void;
	move?(press: Press, event: PointerEvent): void;
	owns?(event: PointerEvent): boolean;
	release?(press: Press): void;
	readonly secondPress?: 'abandon';
	start?(press: Press): void;
}

export interface PressArbiter {
	abandon: () => void;
	current: <Press>(owner: PressOwner<Press>) => Press | undefined;
	end: () => void;
	pointerType: (owner: PressOwner<unknown>) => string | undefined;
}

interface PressOptions {
	admit?: (event: PointerEvent) => boolean;
	owners: ReadonlyArray<PressOwner<unknown>>;
}

interface Held {
	owner: PressOwner<unknown>;
	pointerId: number;
	press: unknown;
}

const bound = new WeakMap<HTMLElement, AbortSignal>();

function decide({ admit, owners }: PressOptions, event: PointerEvent): Held | undefined {
	const { pointerId } = event;
	const part = owners.find((owner) => owner.owns?.(event) === true);

	if (part) {
		const press = part.grab(event);

		return press === undefined ? undefined : { owner: part, pointerId, press };
	}
	if (admit?.(event) === false) return undefined;

	for (const owner of owners) {
		const press = owner.owns ? undefined : owner.grab(event);

		if (press !== undefined) return { owner, pointerId, press };
	}

	return undefined;
}

export function bindPresses(
	target: HTMLElement,
	options: PressOptions,
	signal: AbortSignal,
): PressArbiter {
	if (__DEV__ && bound.get(target)?.aborted === false) {
		throw new Error('This element already has a press arbiter; give that one another owner');
	}

	let held: Held | undefined;
	let pointer: undefined | { owner: PressOwner<unknown> | undefined; type: string };

	const release = ({ owner, press }: Held): void => {
		held = undefined;
		owner.release?.(press);
	};
	const end = (): void => {
		if (!held) return;

		release(held);
		pointer = undefined;
	};
	const cancel = (by: 'abandon' | 'pointer'): void => {
		held?.owner.cancel?.(held.press, by);
		end();
	};
	const start = (event: PointerEvent): void => {
		const { pointerId, pointerType: type } = event;

		pointer = { owner: undefined, type };
		held = decide(options, event);
		pointer = held && { owner: held.owner, type };
		if (!held) return;

		const { owner, press } = held;

		if (owner.isCaptureLate !== true) capturePointer(target, pointerId);
		owner.start?.(press);
	};
	const whileHeld = (
		type: 'lostpointercapture' | 'pointercancel' | 'pointerleave' | 'pointermove' | 'pointerup',
		handle: (hold: Held, event: PointerEvent) => void,
	): void => {
		target.addEventListener(
			type,
			(event) => {
				if (held?.pointerId === event.pointerId) handle(held, event);
			},
			{ signal },
		);
	};

	bound.set(target, signal);
	target.addEventListener(
		'pointerdown',
		(event) => {
			if (event.button !== 0) return;
			if (!held || held.pointerId === event.pointerId) {
				end();
				start(event);
				return;
			}

			if (held.owner.secondPress === 'abandon') cancel('abandon');
		},
		{ signal },
	);
	whileHeld('pointermove', ({ owner, press }, event) => {
		owner.move?.(press, event);
	});
	whileHeld('pointercancel', () => {
		cancel('pointer');
	});
	// Capturing late takes a touch away from the child it landed on, and that child's `lostpointercapture` bubbles up here
	whileHeld('lostpointercapture', ({ owner }, event) => {
		if (owner.isCaptureLate !== true || event.target === target) end();
	});
	whileHeld('pointerleave', ({ owner }, event) => {
		if (owner.isCaptureLate === true && !target.hasPointerCapture(event.pointerId)) end();
	});
	whileHeld('pointerup', (hold, event) => {
		release(hold);
		hold.owner.lift?.(hold.press, event);
		pointer = undefined;
	});
	signal.addEventListener('abort', end, { once: true });
	onLetGo(signal, end);

	return {
		abandon: () => {
			cancel('abandon');
		},
		current: <Press>(owner: PressOwner<Press>) =>
			held?.owner === owner ? (held.press as Press) : undefined,
		end,
		pointerType: (owner) =>
			pointer && (pointer.owner ?? owner) === owner ? pointer.type : undefined,
	};
}
