// Structural, so tests drive a plain EventTarget; an HTMLMediaElement satisfies it
export interface PlaybackMedia extends EventTarget {
	readonly currentTime: number;
	readonly duration: number;
	readonly paused: boolean;
	readonly seeking: boolean;
}

export interface PlaybackIdentity {
	durationSeconds: number;
	trackId: string;
}

export interface PlaybackOptions {
	// Read as playback advances; a new answer closes the listen, and `undefined` leaves the playback unreported
	identify: () => PlaybackIdentity | string | undefined;
	// Heard seconds before a listen reports at all; a shorter track needs all but its last second
	minimumSeconds?: number;
	onReport: (report: PlaybackReport) => void;
	reportEverySeconds?: number;
	// Aborting gives the listen its final report and stops listening, as a player hands over to another element
	signal: AbortSignal;
}

// `heardSeconds` is the listen's running total, so a report lost or repeated costs nothing
export interface PlaybackReport {
	durationSeconds?: number;
	heardSeconds: number;
	listenId: string;
	trackId: string;
}

interface OpenListen {
	// Kept from while it played, since `emptied` resets the element's duration before the close reads it
	durationSeconds: number | undefined;
	heardSeconds: number;
	listenId: string;
	// The last whole total sent; an unchanged total is not worth a request
	reportedSeconds: number;
	trackId: string;
}

// `seeking` names a seek outright, so this is the backstop for an engine that moves the clock without one
const maximumStepSeconds = 2;

export function monitorPlayback(media: PlaybackMedia, options: PlaybackOptions): void {
	const { identify, minimumSeconds = 0, onReport, reportEverySeconds = 300, signal } = options;

	if (signal.aborted) return;

	let listen: OpenListen | undefined;
	let lastPosition = media.currentTime;

	function syncListen(): void {
		const identity = readIdentity(identify());

		if (listen && listen.trackId !== identity?.trackId) closeListen();
		if (!identity) return;

		listen = listen ?? {
			durationSeconds: undefined,
			heardSeconds: 0,
			listenId: crypto.randomUUID(),
			reportedSeconds: 0,
			trackId: identity.trackId,
		};

		if (identity.durationSeconds !== undefined) {
			listen.durationSeconds = Math.floor(identity.durationSeconds);
		} else if (Number.isFinite(media.duration)) {
			listen.durationSeconds = Math.floor(media.duration);
		}
	}

	function report(): void {
		if (!listen) return;

		const total = Math.floor(listen.heardSeconds);
		const { durationSeconds, listenId, trackId } = listen;
		if (total < reportFromSeconds(minimumSeconds, durationSeconds)) return;
		if (total === listen.reportedSeconds) return;

		listen.reportedSeconds = total;
		onReport({
			...(durationSeconds === undefined ? {} : { durationSeconds }),
			heardSeconds: total,
			listenId,
			trackId,
		});
	}

	function closeListen(): void {
		report();
		listen = undefined;
	}

	function onTimeUpdate(): void {
		const position = media.currentTime;
		const step = position - lastPosition;

		lastPosition = position;

		if (media.paused || media.seeking) return;

		if (listen && step > 0 && step <= maximumStepSeconds) listen.heardSeconds += step;
		syncListen();
		if (listen && listen.heardSeconds - listen.reportedSeconds >= reportEverySeconds) report();
	}

	function onSeek(): void {
		lastPosition = media.currentTime;
	}

	function onSeeked(): void {
		if (!media.paused) syncListen();
	}

	media.addEventListener(
		'playing',
		() => {
			syncListen();
			lastPosition = media.currentTime;
		},
		{ signal },
	);
	media.addEventListener('timeupdate', onTimeUpdate, { signal });
	media.addEventListener('seeking', onSeek, { signal });
	media.addEventListener('seeked', onSeeked, { signal });
	media.addEventListener('pause', report, { signal });
	media.addEventListener('ended', closeListen, { signal });
	// `load()` swaps the source, which is how a player changes track
	media.addEventListener('emptied', closeListen, { signal });

	// A mobile browser can kill a playing tab with nothing further fired
	document.addEventListener(
		'visibilitychange',
		() => {
			if (document.visibilityState === 'hidden') report();
		},
		{ signal },
	);
	window.addEventListener('pagehide', report, { signal });

	signal.addEventListener('abort', report, { once: true });

	// The `playing` that started this has already fired
	if (!media.paused) syncListen();
}

function readIdentity(answer: PlaybackIdentity | string | undefined) {
	if (typeof answer === 'string') return { durationSeconds: undefined, trackId: answer };

	return answer;
}

function reportFromSeconds(minimumSeconds: number, durationSeconds: number | undefined): number {
	if (durationSeconds === undefined) return minimumSeconds;

	return Math.min(minimumSeconds, durationSeconds - 1);
}
