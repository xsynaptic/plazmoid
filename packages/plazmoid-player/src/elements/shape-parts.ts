import type { PlayerContext } from '#elements/player-context.ts';

type PartOption = 'isArtworkEnabled' | 'isOverlayEnabled' | 'isPanelEnabled' | 'isScopeEnabled';

export type ShapeOption = 'isOverlayPanelScreen' | 'isProgressStripScreen' | PartOption;

// The overlay wraps its artwork, so the wrapper goes with it
const optionalParts: ReadonlyArray<[option: PartOption, selector: string]> = [
	['isArtworkEnabled', 'pzm-artwork, .pzm-overlay-art'],
	['isOverlayEnabled', 'pzm-overlay, pzm-overlay-toggle'],
	['isPanelEnabled', 'pzm-panel, pzm-panel-toggle'],
	['isScopeEnabled', 'pzm-scope'],
];

export function shapeParts(fragment: Element, context: PlayerContext): void {
	for (const [option, selector] of optionalParts) {
		if (context[option]) continue;

		for (const part of fragment.querySelectorAll(selector)) part.remove();
	}

	if (!context.openTrackMenu) fragment.querySelector('pzm-track-menu-button')?.remove();

	const [previous, next] = [...fragment.querySelectorAll<HTMLElement>('pzm-step-button')];

	if (previous && next) placeSeekButtons(previous, next, context.store.getState().seekSeconds);
}

function placeSeekButtons(previous: HTMLElement, next: HTMLElement, seconds: number): void {
	const back = document.createElement('pzm-seek-button');
	const forward = document.createElement('pzm-seek-button');

	back.setAttribute('seconds', String(-seconds));
	forward.setAttribute('seconds', String(seconds));
	previous.dataset.seek = 'after';
	next.dataset.seek = 'before';
	previous.after(back);
	next.before(forward);
}
