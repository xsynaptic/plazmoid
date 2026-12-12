import type { CuePoint, Track } from '@xsynaptic/plazmoid-core';
import type { WaveMarker } from '@xsynaptic/plazmoid-ui';

// Cue sheets round times to hundredths of a second or CD frames, so a cue this close to 0 starts the track
const trackStartToleranceSeconds = 0.05;

function cueLabel({ artistLine, title }: Pick<CuePoint, 'artistLine' | 'title'>): string {
	return artistLine === '' ? title : `${artistLine} - ${title}`;
}

// Past the last timestamp of a tracklist carrying more tracks than timestamps, the label is a guess
export function toPanelMarkers(
	cuePoints: ReadonlyArray<CuePoint>,
	trackCount: number,
	partialNote: string,
): Array<WaveMarker> {
	return cuePoints.map((cuePoint, index) => {
		const { artistLine: artist, startSeconds: start, title } = cuePoint;
		const label = cueLabel(cuePoint);

		if (index < cuePoints.length - 1 || trackCount <= cuePoints.length) {
			return { artist, label, start, title };
		}

		return {
			artist,
			dimmed: true,
			label: `${label} (${partialNote})`,
			start,
			title: `${title} (${partialNote})`,
		};
	});
}

export function withTrackStart(cues: ReadonlyArray<WaveMarker>, track: Track): Array<WaveMarker> {
	const [first, ...rest] = cues;

	if (!first || first.start > trackStartToleranceSeconds) {
		return [toTrackStartMarker(track), ...cues];
	}

	return [{ ...first, start: 0 }, ...rest];
}

export function toStripMarkers(cuePoints: ReadonlyArray<CuePoint>): Array<WaveMarker> {
	return cuePoints.map((cuePoint) => ({
		artist: cuePoint.artistLine,
		label: cueLabel(cuePoint),
		start: cuePoint.startSeconds,
		title: cuePoint.title,
	}));
}

export function toTrackStartMarker(track: Track): WaveMarker {
	return { artist: track.artistLine, label: cueLabel(track), start: 0, title: track.title };
}
