import type { PeaksSource } from '#lib/peaks-source.ts';

import { createPeaksRequest } from '#lib/peaks-request.ts';
import { createPendingList } from '#lib/time-regions.ts';

interface PeaksFeed {
	ask: (wanted: [number, number] | undefined) => void;
	due: (delayMs: number) => { isWaiting: boolean; spans: Array<[number, number]> };
	follow: (source: PeaksSource | undefined) => void;
}

export function createPeaksFeed(repaint: () => void): PeaksFeed {
	let pending = createPendingList();
	let source: PeaksSource | undefined;
	let asked: [number, number] | undefined;

	function didUpdatePending(): boolean {
		return pending.write(asked && source?.pending(...asked));
	}

	const asker = createPeaksRequest(() => {
		didUpdatePending();
		repaint();
	});

	function request(fromSeconds: number, toSeconds: number): ReturnType<PeaksSource['request']> {
		const changed = source?.request(fromSeconds, toSeconds);

		asked = [fromSeconds, toSeconds];
		if (didUpdatePending()) repaint();

		return changed;
	}

	return {
		ask: (wanted) => {
			asker.ask(request, wanted);
		},
		due: (delayMs) => {
			const spans = pending.due(delayMs);

			return { isWaiting: spans.length < pending.size(), spans };
		},
		follow: (next) => {
			if (next === source) {
				asker.changed();
				return;
			}

			source = next;
			asked = undefined;
			pending = createPendingList();
			asker.reset();
		},
	};
}
