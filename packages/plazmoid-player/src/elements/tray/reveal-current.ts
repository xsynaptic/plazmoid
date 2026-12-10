// Scrolls before the list is first painted, so it never flashes at the top and then jumps
export function bindRevealCurrent(tray: HTMLElement, list: HTMLElement, signal: AbortSignal): void {
	let isShown = false;

	observeResize(
		tray,
		() => {
			const wasShown = isShown;

			isShown = tray.getClientRects().length > 0;
			if (isShown && !wasShown) revealCurrent(list);
		},
		signal,
	);
}

// Bounding rects can disagree in WebKit while the sheet slides in, but row offsets don't
function revealCurrent(list: HTMLElement): void {
	const scroller = scrollContainerOf(list);
	if (!scroller) return;

	const first = list.firstElementChild;
	const before = list.querySelector(':scope > [data-current]')?.previousElementSibling;

	scroller.scrollTop =
		first instanceof HTMLElement && before instanceof HTMLElement
			? before.offsetTop - first.offsetTop
			: 0;
}

function scrollContainerOf(list: HTMLElement): HTMLElement | undefined {
	for (
		let node: HTMLElement | null = list;
		node && node !== document.body;
		node = node.parentElement
	) {
		const { overflowY } = getComputedStyle(node);

		if (overflowY === 'auto' || overflowY === 'scroll') return node;
	}

	return undefined;
}
import { observeResize } from '@xsynaptic/plazmoid-ui/element';
