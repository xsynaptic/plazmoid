import type { PlayerStore } from '@xsynaptic/plazmoid-core';

import { bind } from '@xsynaptic/plazmoid-core';
import { appendOnce, PzmBaseElement, template } from '@xsynaptic/plazmoid-ui/element';

import { playerContext } from '#elements/player-context.ts';
import { cloneIcon } from '#lib/icons.ts';

type ReportedStatus = (typeof reportedStatuses)[number];

const reportedStatuses = [
	'capped',
	'error',
	'loading',
	'unplayable',
] as const satisfies ReadonlyArray<PlayerStore['status']>;

const statusAttributes = { isVisible: 'data-visible' } as const satisfies Record<
	string,
	`data-${string}`
>;

const renderRegion = template(
	'<span aria-live="polite" class="pzm-status" role="status"></span>',
	HTMLSpanElement,
);

export class PlayerStatusRegion extends PzmBaseElement {
	#alert: SVGSVGElement | undefined;

	readonly #region = renderRegion();

	#shown: ReportedStatus | undefined;

	protected connect(signal: AbortSignal): void {
		const { icons, labels, store } = playerContext(this);

		if (!this.#alert) this.#alert = cloneIcon(icons, 'alert');

		const alert = this.#alert;
		const region = this.#region;

		appendOnce(this, region);
		bind(
			store,
			selectReported,
			(reported) => {
				region.toggleAttribute(statusAttributes.isVisible, reported !== undefined);
				if (reported === undefined || reported === this.#shown) return;

				this.#shown = reported;
				region.dataset.status = reported;
				region.replaceChildren(...(reported === 'error' ? [alert] : []), labels[reported]);
			},
			signal,
		);
	}
}

function selectReported(state: PlayerStore): ReportedStatus | undefined {
	return reportedStatuses.find((status) => status === state.status);
}
