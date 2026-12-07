import { movedIndex } from '@xsynaptic/plazmoid-core';

import { dropIndex } from '#elements/tray/drop-index.ts';

const autoScrollMarginPx = 32;
const autoScrollPxPerSecond = 600;

const dragAttributes = { isDragging: 'data-dragging' } as const satisfies Record<
	string,
	`data-${string}`
>;

export interface RowDrag {
	onPointerCancel: (event: Pick<RowPointer, 'pointerId'>) => void;
	onPointerDown: (event: RowPointerDown, from: number) => void;
	onPointerMove: (event: RowPointer) => void;
	onPointerUp: (event: Pick<RowPointer, 'pointerId'>) => void;
}

interface DragSession {
	frame: number | undefined;
	from: number;
	lastFrameTime: number | undefined;
	// Row centres in the list's content box, so scrolling never invalidates them
	midpoints: Array<number>;
	paintedY: number | undefined;
	pointerId: number;
	pointerY: number;
	rowHeight: number;
	rows: Array<HTMLElement>;
	scroller: Scroller | undefined;
	startContentY: number;
	to: number;
}

interface Scroller {
	node: HTMLElement;
	range: number;
}

interface RowPointer {
	clientY: number;
	pointerId: number;
}

interface RowPointerDown extends RowPointer {
	currentTarget: Element;
}

// An abort drops a drag in flight; the transforms go with the rows it leaves behind
export function createRowDrag(
	getList: () => HTMLElement | null,
	onMove: (from: number, to: number) => void,
	signal: AbortSignal,
): RowDrag {
	let session: DragSession | undefined;

	// Paints only here, so each frame reads before it writes
	function tick(time: number): void {
		const list = getList();
		if (!list || !session) return;

		const elapsed = session.lastFrameTime === undefined ? 0 : time - session.lastFrameTime;

		session.lastFrameTime = time;
		session.frame = requestAnimationFrame(tick);

		const y = contentY(list, session.pointerY);

		paintSession(session, y + autoScroll(session.scroller, session.pointerY, elapsed));
	}

	function finish(shouldCommit: boolean): void {
		const finished = session;
		if (!finished) return;

		const list = getList();

		session = undefined;
		if (shouldCommit && list) {
			finished.to = dropIndex(finished.midpoints, finished.from, contentY(list, finished.pointerY));
		}
		closeSession(finished);

		for (const row of finished.rows) row.style.transform = '';
		finished.rows[finished.from]?.removeAttribute(dragAttributes.isDragging);

		if (shouldCommit && finished.to !== finished.from) onMove(finished.from, finished.to);
	}

	signal.addEventListener(
		'abort',
		() => {
			if (session) closeSession(session);
			session = undefined;
		},
		{ once: true },
	);

	return {
		// A second finger lifting elsewhere in the list reaches a delegated listener too, and is not this drag's release
		onPointerCancel: (event) => {
			if (event.pointerId !== session?.pointerId) return;

			finish(false);
		},

		// Capture on the handle routes every later event to it, so the drag needs no document listeners
		onPointerDown: (event, from) => {
			const list = getList();
			if (!list || session) return;

			const opened = openSession(list, event, from);
			if (!opened) return;

			event.currentTarget.setPointerCapture(event.pointerId);

			session = opened;
			opened.frame = requestAnimationFrame(tick);
		},

		onPointerMove: (event) => {
			if (event.pointerId !== session?.pointerId) return;

			session.pointerY = event.clientY;
		},

		onPointerUp: (event) => {
			if (event.pointerId !== session?.pointerId) return;

			finish(true);
		},
	};
}

// The frame read the list's position before this scroll, so the caller adds what it returns
function autoScroll(scroller: Scroller | undefined, pointerY: number, elapsed: number): number {
	if (!scroller) return 0;

	const direction = scrollDirection(scroller.node.getBoundingClientRect(), pointerY);
	if (direction === 0) return 0;

	const { scrollTop } = scroller.node;
	const next = Math.min(
		Math.max(scrollTop + direction * autoScrollPxPerSecond * (elapsed / 1000), 0),
		scroller.range,
	);

	scroller.node.scrollTop = next;

	return next - scrollTop;
}

// The transforms are the caller's to clear
function closeSession(session: DragSession): void {
	if (session.frame !== undefined) cancelAnimationFrame(session.frame);
}

// Read live: the overlay's slide and sheet drag move the list without scrolling it
function contentY(list: HTMLElement, clientY: number): number {
	return clientY - list.getBoundingClientRect().top + list.scrollTop;
}

function openSession(list: HTMLElement, event: RowPointer, from: number): DragSession | undefined {
	const rows = [...list.querySelectorAll<HTMLElement>('.pzm-tray-track')];
	const row = rows[from];
	if (!row) return undefined;

	const listTop = list.getBoundingClientRect().top;
	const { scrollTop } = list;
	const scroller = scrollerOf(list);
	const session: DragSession = {
		frame: undefined,
		from,
		lastFrameTime: undefined,
		midpoints: rows.map((node) => {
			const rect = node.getBoundingClientRect();

			return rect.top + rect.height / 2 - listTop + scrollTop;
		}),
		paintedY: undefined,
		pointerId: event.pointerId,
		pointerY: event.clientY,
		rowHeight: row.getBoundingClientRect().height,
		rows,
		scroller: scroller && { node: scroller, range: scroller.scrollHeight - scroller.clientHeight },
		startContentY: event.clientY - listTop + scrollTop,
		to: from,
	};

	// After every read, so the mark costs no forced restyle
	row.toggleAttribute(dragAttributes.isDragging, true);

	return session;
}

function paintSession(session: DragSession, y: number): void {
	if (y === session.paintedY) return;

	session.paintedY = y;
	session.to = dropIndex(session.midpoints, session.from, y);

	for (const [index, row] of session.rows.entries()) {
		const offset =
			index === session.from
				? y - session.startContentY
				: (movedIndex(index, session.from, session.to) - index) * session.rowHeight;

		row.style.transform = offset === 0 ? '' : `translateY(${String(offset)}px)`;
	}
}

function scrollDirection({ bottom, top }: DOMRect, pointerY: number): number {
	if (pointerY - top < autoScrollMarginPx) return -1;
	if (bottom - pointerY < autoScrollMarginPx) return 1;

	return 0;
}

// The overlay lifts the list's height cap, so an ancestor scrolls there instead
function scrollerOf(list: HTMLElement): HTMLElement | undefined {
	for (let node: HTMLElement | null = list; node; node = node.parentElement) {
		const { overflowY } = getComputedStyle(node);

		if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
			return node;
		}
	}

	return undefined;
}
