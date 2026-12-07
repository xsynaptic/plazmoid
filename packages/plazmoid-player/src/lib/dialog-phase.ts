export interface DialogPhase {
	close: () => void;
	show: () => void;
	slide: () => void;
}

interface DialogPhaseOptions {
	onClosed?: () => void;
	// A microtask after any close, the browser's own Escape included
	onDismissed?: () => void;
	// Escape or the back gesture, when the dialog's closing runs through something else first
	onRequest?: () => void;
}

// Animated rather than a CSS exit, so a close slides from wherever a drag left the dialog
export function bindDialogPhase(
	dialog: HTMLDialogElement,
	{ onClosed, onDismissed, onRequest }: DialogPhaseOptions,
	signal: AbortSignal,
): DialogPhase {
	type Phase = { exit: Animation; kind: 'exiting' } | { kind: 'closed' } | { kind: 'open' };

	let phase: Phase = { kind: 'closed' };

	const close = (): void => {
		if (phase.kind === 'exiting') phase.exit.cancel();

		phase = { kind: 'closed' };
		dialog.style.translate = '';
		if (dialog.open) dialog.close();
		onClosed?.();
	};
	const finish = async (exit: Animation): Promise<void> => {
		try {
			await exit.finished;
		} catch {
			// A show or close cancels the exit and owns the dialog from there
			return;
		}

		close();
	};
	const slide = (): void => {
		if (phase.kind !== 'open') return;

		const exit = dialog.animate({ opacity: 0, translate: '0 100%' }, dialogTransition(dialog));

		phase = { exit, kind: 'exiting' };
		void finish(exit);
	};
	// The attribute rather than `close`, which Chrome skips when Escape closes the overlay after a nested sheet
	const observer = new MutationObserver(() => {
		if (dialog.open) return;
		if (phase.kind !== 'closed') close();

		onDismissed?.();
	});

	observer.observe(dialog, { attributeFilter: ['open'] });
	signal.addEventListener(
		'abort',
		() => {
			observer.disconnect();
			close();
		},
		{ once: true },
	);
	// The browser lets a close request wait only while it is cancelable; one that is not closes at once
	dialog.addEventListener(
		'cancel',
		(event) => {
			if (!event.cancelable) return;

			event.preventDefault();
			(onRequest ?? slide)();
		},
		{ signal },
	);

	return {
		close,
		show: () => {
			close();
			dialog.showModal();
			phase = { kind: 'open' };
		},
		slide,
	};
}

function dialogTransition(dialog: HTMLElement): KeyframeAnimationOptions {
	const { transitionDuration, transitionTimingFunction } = getComputedStyle(dialog);
	// eslint-disable-next-line unicorn/prefer-number-coercion -- parsing has to stop at the unit
	const seconds = Number.parseFloat(transitionDuration);

	// A dialog with no stylesheet reports no transition, and closes at once
	return {
		duration: Number.isFinite(seconds) ? seconds * 1000 : 0,
		easing: transitionTimingFunction || 'linear',
		fill: 'forwards',
	};
}
