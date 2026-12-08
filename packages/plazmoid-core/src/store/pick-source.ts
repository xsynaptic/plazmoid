import type { PlayerUrls, QueuedTrack, StreamResolution, StreamSource } from '#types.ts';

interface PickedSource {
	isTypeDeclined: boolean;
	source: StreamSource;
}

export function pickSource(
	sources: ReadonlyArray<StreamSource>,
	canPlay: (type: string) => boolean,
): PickedSource | undefined {
	const [first] = sources;
	if (first === undefined) return undefined;

	for (const source of sources) {
		if (source.type === undefined || canPlay(source.type)) {
			return { isTypeDeclined: false, source };
		}
	}

	return { isTypeDeclined: true, source: first };
}

export function resolveStream(urls: PlayerUrls, track: QueuedTrack): Promise<StreamResolution> {
	if (urls.stream) return urls.stream(track);

	return Promise.resolve({ sources: track.sources ?? [], status: 'ok' });
}
