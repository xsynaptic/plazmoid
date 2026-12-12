import type { PlayerStore } from '@xsynaptic/plazmoid-core';

import { bind, displayedTrack } from '@xsynaptic/plazmoid-core';
import { appendOnce, PzmBaseElement, template } from '@xsynaptic/plazmoid-ui/element';

import { controlOrigin, playerContext } from '#elements/player-context.ts';

const renderCell = template('<span class="pzm-track-metadata"></span>', HTMLSpanElement);

export class PlayerTrackMetadata extends PzmBaseElement {
	readonly #cell = renderCell();

	protected connect(signal: AbortSignal): void {
		const { renderTrackMetadata, store } = playerContext(this);
		const origin = controlOrigin(this);

		this.hidden = true;
		if (!renderTrackMetadata) return;

		appendOnce(this, this.#cell);
		bind(
			store,
			selectTrack,
			(track) => {
				const content = track ? renderTrackMetadata(track, origin) : undefined;

				this.hidden = content === undefined || content === '';
				this.#cell.replaceChildren(content ?? '');
			},
			signal,
		);
	}
}

function selectTrack(state: PlayerStore) {
	return displayedTrack(state);
}
