import type { WritablePlayerStoreOptions } from '#store/player-types.ts';
import type { CuePoint, JsonRecord, Track, TrackDetail } from '#types.ts';

import { isRecord } from '#lib/is-record.ts';
import { isJsonRecord } from '#store/stored-shapes.ts';

export interface MetadataIntake {
	detail: (detail: TrackDetail) => TrackDetail;
	track: <Taken extends Track>(track: Taken) => Taken;
}

// Refused metadata is dropped and its track or cue point kept, so a stale field never costs a queue
export function createMetadataIntake({
	parseCueMetadata,
	parseTrackMetadata,
}: Pick<WritablePlayerStoreOptions, 'parseCueMetadata' | 'parseTrackMetadata'>): MetadataIntake {
	function cue(point: CuePoint): CuePoint {
		if (!isRecord(point) || point.metadata === undefined) return point;

		return withMetadata(point, parsedMetadata(point.metadata, parseCueMetadata));
	}

	return {
		// A resolver's answer is not validated, so anything unexpected lands as it was rather than throwing
		detail(detail) {
			const { cuePoints } = detail;
			if (!isList(cuePoints)) return detail;

			const taken = cuePoints.map((point) => cue(point));

			return taken.every((point, index) => point === cuePoints[index])
				? detail
				: { ...detail, cuePoints: taken };
		},

		track(track) {
			if (track.metadata === undefined) return track;

			return withMetadata(track, parsedMetadata(track.metadata, parseTrackMetadata));
		},
	};
}

// `Array.isArray` alone narrows a readonly array to `any[]`
function isList(value: ReadonlyArray<CuePoint> | undefined): value is ReadonlyArray<CuePoint> {
	return Array.isArray(value);
}

// A throwing parser refuses, as a hook that throws is reported and passed over
function parsedMetadata(
	value: unknown,
	parse: ((value: unknown) => JsonRecord | undefined) | undefined,
): JsonRecord | undefined {
	if (!isJsonRecord(value)) return undefined;
	if (!parse) return value;

	try {
		return parse(value);
	} catch (error) {
		reportError(error);
		return undefined;
	}
}

function withMetadata<Holder extends CuePoint | Track>(
	holder: Holder,
	metadata: JsonRecord | undefined,
): Holder {
	if (metadata === holder.metadata) return holder;

	const taken = { ...holder };

	if (metadata === undefined) {
		delete taken.metadata;
		return taken;
	}

	taken.metadata = metadata;
	return taken;
}
