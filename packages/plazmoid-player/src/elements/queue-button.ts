import type { PzmButton } from '@xsynaptic/plazmoid-ui';

import { appendOnce, PzmBaseElement, requireChild, template } from '@xsynaptic/plazmoid-ui/element';

import type { PlayerIcons } from '#types.ts';
import type { ViewStore } from '#view/view-store.ts';

import { playerContext } from '#elements/player-context.ts';
import { holdMenuSurface } from '#elements/track-menu.ts';
import { trayModule } from '#elements/tray/tray-module.ts';
import { bindButton } from '#lib/bind-button.ts';
import { bindPreload } from '#lib/bind-preload.ts';
import { bindDismiss } from '#lib/dismiss.ts';
import { cloneIcon } from '#lib/icons.ts';
import { openModule } from '#lib/lazy-module.ts';
import { renderPzmButton } from '#lib/pzm-button.ts';
import { supersede } from '#lib/supersede.ts';

interface QueueParts {
	control: HTMLDivElement;
	trigger: PzmButton;
}

const trayParts = '.pzm-queue-popover > :is(.pzm-header, pzm-tray)';

const renderControl = template('<div class="pzm-queue"></div>', HTMLDivElement);

const renderPopover = template(
	/* HTML */ `
		<div class="pzm-popover pzm-queue-popover">
			<div class="pzm-header">
				<span class="pzm-header-title"></span><pzm-queue-actions></pzm-queue-actions>
			</div>
			<pzm-tray></pzm-tray>
		</div>
	`,
	HTMLDivElement,
);

export class PlayerQueueButton extends PzmBaseElement {
	#parts: QueueParts | undefined;

	protected connect(signal: AbortSignal): void {
		const { icons, labels, queueHeader, report, store, view } = playerContext(this);

		if (!this.#parts) this.#parts = renderQueueParts(icons);

		const { control, trigger } = this.#parts;
		const opened = supersede(signal);

		appendOnce(this, control);
		trigger.setAttribute('aria-label', labels.queue);
		bindPreload({ preload: trayModule.preload, store, trigger }, signal);
		bindDismiss(
			{
				container: control,
				isOpen: () => view.getState().isTrayOpen,
				isOwnTarget: (target) => trigger.contains(target) || target.closest(trayParts) !== null,
				onDismiss: () => {
					view.getState().setTrayOpen(false);
				},
				trigger,
			},
			signal,
		);
		bindButton(
			{
				apply: (isOpen) => {
					trigger.setAttribute('expanded', String(isOpen));
					opened.cancel();
					if (!isOpen) return;

					const traySignal = opened.next();

					void openModule(trayModule, {
						onFailure: () => {
							view.getState().setTrayOpen(false);
						},
						onOpen: () => {
							showTray(control, queueHeader ? undefined : labels.queue, traySignal);
						},
						signal: traySignal,
					});
				},
				button: trigger,
				press: (state) => {
					const isOpening = !state.isTrayOpen;

					state.toggleTray();
					if (isOpening) report({ action: 'open', part: 'tray' });
				},
				select: isTrayOpen,
				store: view,
			},
			signal,
		);
	}
}

function isTrayOpen(state: ViewStore): boolean {
	return state.isTrayOpen;
}

function showTray(control: HTMLElement, title: string | undefined, signal: AbortSignal): void {
	const popover = renderPopover();
	const heading = requireChild(popover, '.pzm-header-title', HTMLElement);

	if (title === undefined) heading.remove();
	else heading.textContent = title;
	holdMenuSurface(popover, signal);
	control.prepend(popover);
	signal.addEventListener(
		'abort',
		() => {
			popover.remove();
		},
		{ once: true },
	);
}

function renderQueueParts(icons: PlayerIcons): QueueParts {
	const control = renderControl();
	const trigger = renderPzmButton({ icons: [cloneIcon(icons, 'queue')] });

	control.append(trigger);

	return { control, trigger };
}
