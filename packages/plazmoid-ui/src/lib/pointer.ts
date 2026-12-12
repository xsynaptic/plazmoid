export function isInside(box: DOMRect, x: number, y: number): boolean {
	return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

export function capturePointer(target: HTMLElement, pointerId: number): void {
	try {
		target.setPointerCapture(pointerId);
	} catch {
		// A synthetic pointer has no id to capture; the gesture carries on uncaptured
	}
}
