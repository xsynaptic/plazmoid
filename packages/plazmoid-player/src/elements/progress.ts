import type { PlayerStore } from '@xsynaptic/plazmoid-core';

import { bind, isLoaded } from '@xsynaptic/plazmoid-core';
import { PzmSlider } from '@xsynaptic/plazmoid-ui';
import { appendOnce, PzmBaseElement, requireChild, template } from '@xsynaptic/plazmoid-ui/element';

import { bindBuffered } from '#elements/bind-buffered.ts';
import { bindScrubPreview } from '#elements/bind-scrub-preview.ts';
import { playerContext } from '#elements/player-context.ts';
import { formatSpokenPosition } from '#elements/time-slider/spoken-time.ts';

const renderStrip = template(
	/* HTML */ `
		<div class="pzm-progress">
			<pzm-slider
				double-press="none"
				entry="none"
				key-step="5"
				scrub
				spoken-step="1"
				step="0"
			></pzm-slider>
		</div>
	`,
	HTMLDivElement,
);

export class PlayerProgress extends PzmBaseElement {
	readonly #strip = renderStrip();

	protected connect(signal: AbortSignal): void {
		const { labels, store, view } = playerContext(this);

		appendOnce(this, this.#strip);

		const slider = requireChild(this.#strip, 'pzm-slider', PzmSlider);

		slider.setAttribute('aria-label', labels.seek);
		slider.addEventListener(
			'change',
			() => {
				store.getState().seek(slider.value);
			},
			{ signal },
		);

		bind(
			store,
			selectDuration,
			(durationSeconds) => {
				slider.setAttribute('aria-hidden', String(durationSeconds === undefined));
				slider.disabled = durationSeconds === undefined;
				slider.max = durationSeconds ?? 0;
				slider.formatSpokenValue = (seconds) =>
					formatSpokenPosition(labels.seekPosition, slider, {
						currentSeconds: seconds,
						durationSeconds,
					});
			},
			signal,
		);
		bind(
			store,
			(state) => state.currentTimeSeconds,
			(seconds) => {
				slider.value = seconds;
			},
			signal,
		);
		bindBuffered(slider, store, signal);
		bindScrubPreview(slider, view.getState().setScrubPreview, signal);
	}
}

function selectDuration(state: PlayerStore): number | undefined {
	return isLoaded(state) && state.durationSeconds ? state.durationSeconds : undefined;
}
