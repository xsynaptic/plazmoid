import { guarded } from '@xsynaptic/plazmoid-core';

import type { PlayerRoot } from '#elements/player-root.ts';
import type { Supersede } from '#lib/supersede.ts';
import type { TrackMenuOrigin } from '#types.ts';

import { anySignal } from '#lib/any-signal.ts';
import { supersede } from '#lib/supersede.ts';

interface TrackMenuOpen {
	anchor: HTMLElement;
	origin: TrackMenuOrigin;
	signal: AbortSignal;
	trackId: string;
}

export type OpenTrackMenu = (open: TrackMenuOpen) => void;

const requests = new WeakMap<PlayerRoot, Supersede>();

const surfaces = new WeakMap<Element, AbortSignal>();

const regions = new Set<{ element: Element; onPlaced: () => void }>();

export function bindTrackMenus(root: PlayerRoot, signal: AbortSignal): void {
	requests.set(root, supersede(signal));
}

// A dialog closing under an open popover leaves it open and unseen, so each surface a menu sits in ends it
export function holdMenuSurface(surface: Element, signal: AbortSignal): void {
	surfaces.set(surface, signal);

	for (const region of regions) {
		if (surface.contains(region.element)) region.onPlaced();
	}
}

// A region drawn once would keep the container and signal of the surface it was first drawn in
export function onSurfaceHeld(element: Element, onPlaced: () => void, signal: AbortSignal): void {
	const region = { element, onPlaced };

	regions.add(region);
	signal.addEventListener(
		'abort',
		() => {
			regions.delete(region);
		},
		{ once: true },
	);
}

// Surfaces that already ended are left out, so a region waiting in a closed sheet is not handed a dead signal
export function regionSurface(
	element: HTMLElement,
	root: PlayerRoot,
): { container: HTMLElement; signals: Array<AbortSignal> } {
	return {
		container: menuContainer(element, root),
		signals: surfaceSignals(element, root).filter((signal) => !signal.aborted),
	};
}

export function trackMenuOpener(root: PlayerRoot): OpenTrackMenu | undefined {
	const { onTrackMenu } = root;
	if (!onTrackMenu) return undefined;

	const call = guarded(onTrackMenu);

	return ({ anchor, origin, signal, trackId }) => {
		const lifetimes = requests.get(root);
		if (!lifetimes) return;

		call({
			anchor,
			container: menuContainer(anchor, root),
			origin,
			signal: anySignal([lifetimes.next(), signal, ...surfaceSignals(anchor, root)]),
			trackId,
		});
	};
}

// Outside the open modal everything is inert, and outside the tray popover a click closes the tray
function menuContainer(anchor: HTMLElement, root: PlayerRoot): HTMLElement {
	const dialog = anchor.closest('dialog[open]');
	if (dialog instanceof HTMLElement && root.contains(dialog)) return dialog;

	return anchor.closest<HTMLElement>('.pzm-queue-popover') ?? root;
}

function surfaceSignals(anchor: HTMLElement, root: PlayerRoot): Array<AbortSignal> {
	const signals: Array<AbortSignal> = [];

	let element = anchor.parentElement;

	while (element && element !== root) {
		const signal = surfaces.get(element);

		if (signal) signals.push(signal);
		element = element.parentElement;
	}

	return signals;
}
