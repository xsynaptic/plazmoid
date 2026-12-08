import type { CrossingState, EngineDiagnostic } from '#types.ts';

import { snapshotMedia } from '#engine/audio-engine.ts';

interface OpenCrossing {
	expectedEndMs: number;
	isHiddenAtEnd: boolean;
	// `undefined` until the next track's load says how it started
	state: CrossingState | undefined;
}

// A clean crossing sends nothing; a hidden page killed before the next track plays goes unseen
const slowGapMs = 1000;

// From a track's natural end to the next track playing, so locked phones can be watched in the field
export function createCrossingWatch(report: (diagnostic: EngineDiagnostic) => void) {
	let expectedEndMs: number | undefined;
	let open: OpenCrossing | undefined;

	return {
		cancel: () => {
			open = undefined;
		},
		ended: () => {
			open = {
				expectedEndMs: expectedEndMs ?? Date.now(),
				isHiddenAtEnd: document.hidden,
				state: undefined,
			};
		},
		// The first load after the end says how the next track started; a later one is another action
		loaded: (state: CrossingState) => {
			if (open === undefined) return;

			if (open.state !== undefined) {
				open = undefined;
				return;
			}

			open.state = state;
		},
		playing: (element: HTMLMediaElement) => {
			const crossing = open;

			open = undefined;
			if (crossing?.state === undefined) return;

			const gapMs = Math.max(0, Math.round(Date.now() - crossing.expectedEndMs));

			if (crossing.state === 'ready' && gapMs <= slowGapMs) return;

			report({
				...snapshotMedia(element),
				gapMs,
				isHiddenAtEnd: crossing.isHiddenAtEnd,
				isHiddenAtPlaying: document.hidden,
				kind: 'crossing',
				state: crossing.state,
			});
		},
		refused: () => {
			if (open) open.state = 'refused';
		},
		time: (currentTimeSeconds: number, durationSeconds: number | undefined) => {
			expectedEndMs =
				durationSeconds === undefined
					? undefined
					: Date.now() + (durationSeconds - currentTimeSeconds) * 1000;
		},
	};
}
