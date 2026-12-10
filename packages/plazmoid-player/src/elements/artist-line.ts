import type { PlayerStore } from '@xsynaptic/plazmoid-core';
import type { PzmTicker } from '@xsynaptic/plazmoid-ui';

import { bind, displayedTrack } from '@xsynaptic/plazmoid-core';

import { playerContext } from '#elements/player-context.ts';
import { PlayerElement } from '#elements/player-element.ts';
import { template } from '#lib/render.ts';

const renderLine = template('<span class="pzm-track-artist"></span>', HTMLSpanElement);

export class PlayerArtistLine extends PlayerElement {
	readonly #ticker = document.createElement('pzm-ticker');
	readonly #line = lineAround(this.#ticker);

	protected connect(signal: AbortSignal): void {
		const { store } = playerContext(this);

		this.#ticker.cancellable = true;
		this.appendOnce(this.#line);
		bind(
			store,
			selectArtistLine,
			(artistLine) => {
				this.hidden = artistLine === undefined;
				this.#ticker.text = artistLine;
			},
			signal,
		);
	}
}

function lineAround(ticker: PzmTicker): HTMLSpanElement {
	const line = renderLine();

	line.append(ticker);

	return line;
}

function selectArtistLine(state: PlayerStore): string | undefined {
	return displayedTrack(state)?.artistLine;
}
