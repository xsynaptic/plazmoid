import type { PlayerContext } from '#elements/player-context.ts';

import { holdMenuSurface } from '#elements/track-menu.ts';
import { dialogExit } from '#lib/dialog-exit.ts';
import { cloneIcon } from '#lib/icons.ts';
import { requireChild } from '#lib/render.ts';
import { supersede } from '#lib/supersede.ts';

interface SheetControls {
	close: HTMLElement;
	closeSheet: () => void;
	closeSheetNow: () => void;
	dialog: HTMLDialogElement;
}

export function bindSheets(
	sheets: HTMLElement,
	{ icons, labels }: PlayerContext,
	signal: AbortSignal,
): SheetControls {
	const opener = requireChild(sheets, ':scope > sonic-button', HTMLElement);
	const dialog = requireChild(sheets, 'dialog', HTMLDialogElement);
	const close = requireChild(sheets, '.pzm-overlay-close', HTMLElement);
	const opened = supersede(signal);

	const exit = dialogExit(
		dialog,
		{
			onClosed: () => {
				dialog.close();
			},
		},
		signal,
	);
	const closeSheet = (): void => {
		opened.cancel();
		exit.slide();
	};
	const closeSheetNow = (): void => {
		opened.cancel();
		exit.cancel();
		dialog.close();
	};

	dialog.setAttribute('aria-label', labels.lists);
	opener.setAttribute('aria-label', labels.lists);
	opener.append(cloneIcon(icons, 'tracklist'));
	opener.addEventListener(
		'click',
		() => {
			exit.cancel();
			dialog.showModal();
			holdMenuSurface(dialog, opened.next());
			// Safari reads a script focus after a tap as keyboard focus, so a control focused here draws a ring
			dialog.focus();
		},
		{ signal },
	);
	close.setAttribute('aria-label', labels.close);
	close.append(cloneIcon(icons, 'close'));
	close.addEventListener('click', closeSheet, { signal });
	// Escape and the back gesture close the sheet without going through `closeSheet`
	dialog.addEventListener('cancel', opened.cancel, { signal });

	return { close, closeSheet, closeSheetNow, dialog };
}
