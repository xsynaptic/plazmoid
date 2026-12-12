import type { PlayerStore } from '@xsynaptic/plazmoid-core';

import { cueIndexAt, loadedDetail, loadedTrack } from '@xsynaptic/plazmoid-core';
import {
	appendOnce,
	PzmBaseElement,
	requireChild,
	template,
	writeText,
} from '@xsynaptic/plazmoid-ui/element';

import type { ViewStore } from '#view/view-store.ts';

import { bindPlayer } from '#elements/bind-player.ts';
import { playerContext } from '#elements/player-context.ts';
import { formatModeClock } from '#lib/format.ts';

interface ReadoutView {
	clock: string;
	isCue: boolean;
	meta: string;
	title: string;
}

const readoutAttributes = {
	isCue: 'data-cue',
	isHeld: 'data-held',
} as const;

const renderLayer = template(
	/* HTML */ `
		<div aria-hidden="true" class="pzm-scrub-readout">
			<span class="pzm-scrub-readout-title"></span><span class="pzm-scrub-readout-meta"></span
			><span class="pzm-scrub-readout-clock"></span>
		</div>
	`,
	HTMLDivElement,
);

export class PlayerScrubReadout extends PzmBaseElement {
	readonly #layer = renderLayer();
	readonly #clock = requireChild(this.#layer, '.pzm-scrub-readout-clock', HTMLSpanElement);
	readonly #meta = requireChild(this.#layer, '.pzm-scrub-readout-meta', HTMLSpanElement);
	readonly #title = requireChild(this.#layer, '.pzm-scrub-readout-title', HTMLSpanElement);

	protected connect(signal: AbortSignal): void {
		appendOnce(this, this.#layer);
		const context = playerContext(this);

		bindPlayer(
			context,
			(state, view) => selectReadout(state, view, context.formatClock),
			(view) => {
				this.#apply(view);
			},
			signal,
		);
	}

	// The text stays through a release, so the layer fades out on what it showed
	#apply(view: ReadoutView | undefined): void {
		this.toggleAttribute(readoutAttributes.isHeld, view !== undefined);

		if (view === undefined) return;

		this.toggleAttribute(readoutAttributes.isCue, view.isCue);
		writeText(this.#clock, view.clock);
		writeText(this.#meta, view.meta);
		writeText(this.#title, view.title);
	}
}

function selectReadout(
	state: PlayerStore,
	view: ViewStore,
	format: (seconds: number) => string,
): ReadoutView | undefined {
	const seconds = view.scrubPreviewSeconds;
	const track = loadedTrack(state);
	if (seconds === undefined || track === undefined) return undefined;

	const cuePoints = loadedDetail(state)?.cuePoints ?? [];
	const cuePoint = cuePoints[cueIndexAt(cuePoints, seconds)];
	const clock = formatModeClock(seconds, {
		durationSeconds: state.durationSeconds,
		format,
		timeMode: view.timeMode,
	});

	if (cuePoint === undefined) {
		return { clock, isCue: false, meta: track.artistLine, title: track.title };
	}

	return { clock, isCue: true, meta: cuePoint.artistLine, title: cuePoint.title };
}
