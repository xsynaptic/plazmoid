interface HoverOptions {
	canShow: () => boolean;
	changed: () => void;
	dismiss: () => void;
	isTaken: () => boolean;
	show: () => void;
	valueAt: (event: PointerEvent) => number | undefined;
}

export interface HoverPreview {
	clear: () => void;
	lift: (event: PointerEvent) => void;
	pressedWhileShown: () => boolean;
	restore: () => void;
	value: () => number | undefined;
}

export function bindHoverPreview(
	target: HTMLElement,
	options: HoverOptions,
	signal: AbortSignal,
): HoverPreview {
	let hover: number | undefined;
	let isDismissed = false;
	let isKeyed = false;
	let isPressedWhileShown = false;
	let under: number | undefined;
	let escapeWatch: AbortController | undefined;

	const hold = (value: number | undefined): void => {
		if (value === hover) return;

		hover = value;
		options.changed();
	};

	// A hover holds no focus, so the key is heard on the document (WCAG 1.4.13)
	const watchEscape = (isHovered: boolean): void => {
		if (!isHovered) {
			escapeWatch?.abort();
			escapeWatch = undefined;
			return;
		}
		if (escapeWatch) return;

		escapeWatch = new AbortController();
		target.ownerDocument.addEventListener(
			'keydown',
			(event) => {
				if (hover === undefined || event.key !== 'Escape') return;

				// Stays dismissed until the hover ends, or the next pointer move would bring it straight back
				isDismissed = true;
				hold(undefined);
				options.dismiss();
			},
			{ signal: escapeWatch.signal },
		);
	};
	const hoverAt = (value: number | undefined): void => {
		under = value;
		if (value === undefined) isDismissed = false;
		if (!isDismissed && !isKeyed && !options.isTaken()) hold(value);
		options.show();
		watchEscape(value !== undefined);
	};

	const at = (event: PointerEvent): void => {
		if (event.pointerType === 'touch' || event.buttons !== 0 || !options.canShow()) return;

		isKeyed = false;
		hoverAt(options.valueAt(event));
	};

	target.addEventListener('pointermove', at, { signal });
	// A key hides the hover as typing hides a native tooltip; Escape keeps its own stricter rule
	target.addEventListener(
		'keydown',
		(event) => {
			if (event.key === 'Escape') return;

			isKeyed = true;
			if (hover === undefined) return;

			hold(undefined);
			options.dismiss();
		},
		{ signal },
	);
	for (const type of ['pointerdown', 'pointerleave']) {
		target.addEventListener(
			type,
			() => {
				if (type === 'pointerdown') isPressedWhileShown = hover !== undefined;
				hoverAt(undefined);
			},
			{ signal },
		);
	}
	signal.addEventListener(
		'abort',
		() => {
			watchEscape(false);
		},
		{ once: true },
	);

	return {
		clear: () => {
			hold(undefined);
		},
		lift: (event) => {
			const box = target.getBoundingClientRect();
			const isOver =
				event.clientX >= box.left &&
				event.clientX <= box.right &&
				event.clientY >= box.top &&
				event.clientY <= box.bottom;

			if (isOver) at(event);
		},
		pressedWhileShown: () => isPressedWhileShown,
		restore: () => {
			if (under !== undefined) hoverAt(under);
		},
		value: () => hover,
	};
}
