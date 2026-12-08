import { describe, expect, test } from 'vitest';

import { createMemoryStorage } from '#lib/storage.ts';
import { createWritablePlayerStore } from '#store/player-store.ts';
import {
	canStepBack,
	currentCue,
	nextTrack,
	previousTrack,
	restartThresholdSeconds,
} from '#store/selectors.ts';

function stateAt(
	currentIndex: number | undefined,
	currentTimeSeconds: number,
	playOrder: Array<number>,
) {
	const store = createWritablePlayerStore({ storage: createMemoryStorage() });

	store.setState({ currentIndex, currentTimeSeconds, playOrder });

	return store.getState();
}

describe('canStepBack', () => {
	test('is inert at the top of the first track, where a restart would change nothing', () => {
		expect(canStepBack(stateAt(0, restartThresholdSeconds, [0, 1]))).toBe(false);
	});

	test('steps back from the top of a later track', () => {
		expect(canStepBack(stateAt(1, 0, [0, 1]))).toBe(true);
	});

	test('restarts a lone track once it is past the threshold', () => {
		expect(canStepBack(stateAt(0, restartThresholdSeconds + 1, [0]))).toBe(true);
	});
});

describe('currentCue', () => {
	const cuePoints = [
		{ artistLine: '', startSeconds: 0, title: 'Opening' },
		{ artistLine: '', startSeconds: 60, title: 'Second' },
	];

	function cuedState(currentIndex: number | undefined, currentTimeSeconds: number) {
		const store = createWritablePlayerStore({ storage: createMemoryStorage() });

		store.getState().loadQueue([
			{
				artistLine: 'Nebula Drift',
				releaseTitle: 'Cosmic Drift',
				title: 'Mix',
				trackId: 'a',
			},
		]);
		store.setState({ currentIndex, currentTimeSeconds, details: new Map([['a', { cuePoints }]]) });

		return store.getState();
	}

	test('names the cue the loaded track is inside', () => {
		expect(currentCue(cuedState(0, 90))?.title).toBe('Second');
	});
});

function orderedState(currentIndex: number | undefined, playOrder: Array<number>) {
	const store = createWritablePlayerStore({ storage: createMemoryStorage() });
	const queue = ['a', 'b', 'c'].map((trackId, index) => ({
		artistLine: '',
		queueId: `q${String(index)}`,
		releaseTitle: '',
		title: trackId,
		trackId,
	}));

	store.setState({ currentIndex, playOrder, queue });

	return store.getState();
}

describe('nextTrack and previousTrack', () => {
	test('follow the play order, not the queue order', () => {
		const state = orderedState(0, [2, 0, 1]);

		expect(nextTrack(state)?.trackId).toBe('b');
		expect(previousTrack(state)?.trackId).toBe('c');
	});

	test('before the first play, only the track after the first in order', () => {
		const state = orderedState(undefined, [1, 2, 0]);

		expect(nextTrack(state)?.trackId).toBe('c');
		expect(previousTrack(state)).toBeUndefined();
	});
});
