export interface Dismissable {
	container: HTMLElement;
	isOpen: () => boolean;
	isOwnTarget: (target: Element) => boolean;
	onDismiss: () => void;
	trigger: HTMLElement;
}

export function bindDismiss(dismissable: Dismissable, signal: AbortSignal): void {
	const { container, isOpen, isOwnTarget, onDismiss, trigger } = dismissable;
	const hostPopovers = trackHostPopovers(container, signal);

	// A click rather than a press, since a touch that scrolls the page ends in `pointercancel` and never clicks
	// The path is fixed at dispatch, so a press that removes its own row still counts as inside
	document.addEventListener(
		'click',
		(event) => {
			if (!isOpen() || event.composedPath().includes(container)) return;

			onDismiss();
		},
		{ signal },
	);
	// The keydown runs before the browser's close request, so a host popover it closes still counts as open
	container.addEventListener(
		'keydown',
		(event) => {
			if (!isOpen() || event.key !== 'Escape') return;
			if (!(event.target instanceof Element) || !isOwnTarget(event.target)) return;
			if (hostPopovers.isAnyOpen()) return;

			onDismiss();
			trigger.focus();
		},
		{ signal },
	);
}

// Tracked rather than queried, since `:popover-open` throws in `querySelector` on older Safari
function trackHostPopovers(
	container: HTMLElement,
	signal: AbortSignal,
): { isAnyOpen: () => boolean } {
	const open = new Set<Element>();

	container.addEventListener(
		'toggle',
		(event) => {
			if (!(event.target instanceof Element) || !('newState' in event)) return;

			if (event.newState === 'open') open.add(event.target);
			else open.delete(event.target);
		},
		{ capture: true, signal },
	);

	return {
		// A popover removed while open fires no toggle
		isAnyOpen: () => {
			for (const popover of open) {
				if (!container.contains(popover)) open.delete(popover);
			}

			return open.size > 0;
		},
	};
}
