import { PzmBaseElement, requireChild, template } from '@xsynaptic/plazmoid-ui/element';

import { playerContext } from '#elements/player-context.ts';
import { shapeParts } from '#elements/shape-parts.ts';

const renderBar = template(
	/* HTML */ `
		<section class="pzm-bar">
			<pzm-progress></pzm-progress><pzm-panel></pzm-panel>
			<div class="pzm-bar-grid">
				<pzm-artwork></pzm-artwork>
				<div class="pzm-transport">
					<pzm-step-button direction="previous"></pzm-step-button><pzm-play-button></pzm-play-button
					><pzm-step-button direction="next"></pzm-step-button>
				</div>
				<div class="pzm-track">
					<pzm-title></pzm-title>
					<div class="pzm-track-meta"><pzm-artist-line></pzm-artist-line><pzm-time></pzm-time></div>
					<pzm-scrub-readout></pzm-scrub-readout>
				</div>
				<pzm-time-slider></pzm-time-slider><pzm-status></pzm-status><pzm-scope></pzm-scope
				><pzm-panel-toggle></pzm-panel-toggle><pzm-volume></pzm-volume
				><pzm-track-menu-button></pzm-track-menu-button><pzm-queue-button></pzm-queue-button
				><pzm-overlay-toggle></pzm-overlay-toggle>
			</div>
			<pzm-overlay></pzm-overlay>
		</section>
	`,
	HTMLElement,
);

const optionalParts = [
	['data-menu', 'pzm-track-menu-button'],
	['data-overlay', 'pzm-overlay-toggle'],
	['data-scope', 'pzm-scope'],
] as const;

// The root's options shape the bar once, as it is first placed, so a host sets them before the bar connects
export class PlayerBar extends PzmBaseElement {
	readonly #bar = renderBar();

	protected connect(): void {
		const bar = this.#bar;
		if (bar.parentNode === this) return;

		const context = playerContext(this);

		bar.setAttribute('aria-label', context.labels.nowPlaying);
		shapeParts(bar, context);

		const grid = requireChild(bar, '.pzm-bar-grid', HTMLDivElement);

		for (const [name, part] of optionalParts) {
			grid.toggleAttribute(name, grid.querySelector(`:scope > ${part}`) !== null);
		}
		this.append(bar);
	}
}
