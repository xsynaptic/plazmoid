import type { PlayerRoot } from '#elements/player-root.ts';

import { onSurfaceHeld, regionSurface } from '#elements/track-menu.ts';
import { anySignal } from '#lib/any-signal.ts';
import { supersede } from '#lib/supersede.ts';

interface Region {
	draw: (surface: RegionSurface) => RegionDrawing;
	element: HTMLElement;
	root: PlayerRoot;
	target: HTMLElement;
}

interface RegionDrawing {
	fallback: ReadonlyArray<Node>;
	nodes: () => ReadonlyArray<Node>;
}

interface RegionSurface {
	container: HTMLElement;
	signal: AbortSignal;
}

// Drawn in a microtask, so the placements one overlay layout makes in a task draw the region once
export function bindRegion(region: Region, signal: AbortSignal): void {
	const drawn = supersede(signal);
	let isScheduled = false;

	const draw = (): void => {
		isScheduled = false;
		if (signal.aborted) return;

		drawRegion(region, drawn.next());
	};
	const schedule = (): void => {
		if (isScheduled) return;

		isScheduled = true;
		queueMicrotask(draw);
	};

	schedule();
	onSurfaceHeld(region.element, schedule, signal);
}

function drawRegion({ draw, element, root, target }: Region, drawnSignal: AbortSignal): void {
	const { container, signals } = regionSurface(element, root);
	// The stock parts take the drawing's signal rather than one from where the site places them, so one moved into a later menu still works
	const { fallback, nodes } = draw({ container, signal: anySignal([drawnSignal, ...signals]) });
	let drawnNodes: ReadonlyArray<Node>;

	try {
		drawnNodes = nodes();
	} catch (error) {
		reportError(error);
		drawnNodes = fallback;
	}

	target.replaceChildren(...drawnNodes);
}
