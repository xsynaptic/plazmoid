import type { WaveformBands } from '#lib/band-levels.ts';
import type { PeaksRequest } from '#lib/peaks-request.ts';
import type { TimeRegions } from '#lib/time-regions.ts';
import type { WaveformPeaks } from '#lib/waveform-buckets.ts';

import { overlap } from '#lib/frame-timeline.ts';
import { sortedRegions } from '#lib/time-regions.ts';

export interface PeaksSource {
	bands?: undefined | WaveformBands;
	peaks?: undefined | WaveformPeaks;
	/** Whole spans, since `pending-delay` times each by its start and end */
	pending: (fromSeconds: number, toSeconds: number) => TimeRegions;
	/** Return the same promise while a span is on its way; a new one per call repaints forever */
	request: PeaksRequest;
}

export function staticPeaks({
	bands,
	peaks,
	pending,
}: Partial<Pick<PeaksSource, 'bands' | 'peaks'>> & { pending?: TimeRegions } = {}): PeaksSource {
	const spans = sortedRegions(pending);

	return {
		bands,
		peaks,
		pending: (fromSeconds, toSeconds) =>
			spans.filter((span) => overlap(span, [fromSeconds, toSeconds]) !== undefined),
		request: () => [],
	};
}
