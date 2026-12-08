import { beforeEach, describe, expect, test, vi } from 'vitest';

import { observeMediaElement } from '#engine/media-element.ts';
import { configured, fake, release, resetEngine } from '#test/player-store.ts';

beforeEach(() => {
	resetEngine();
});

function observed() {
	const store = configured();
	const page = new AbortController();
	const seen: Array<{ element: HTMLMediaElement; signal: AbortSignal }> = [];

	observeMediaElement(
		store,
		(element, signal) => {
			seen.push({ element, signal });
		},
		page.signal,
	);

	return { page, seen, store };
}

describe('observeMediaElement', () => {
	test('waits for the first load, then hands over the element', () => {
		const { seen, store } = observed();

		store.getState().setVolume(0.5);
		expect(seen).toHaveLength(0);

		store.getState().playQueue(release);
		expect(seen.map(({ element }) => element)).toEqual([fake.engine.element()]);
	});

	test('a crossing aborts the old element signal and hands over the other', () => {
		const { seen, store } = observed();
		const first = document.createElement('audio');
		const second = document.createElement('audio');

		fake.engine.element.mockReturnValue(first);
		store.getState().playQueue(release);
		fake.engine.element.mockReturnValue(second);
		store.getState().setVolume(0.5);

		expect(seen.map(({ element }) => element)).toEqual([first, second]);
		expect(seen.map(({ signal }) => signal.aborted)).toEqual([true, false]);
	});

	test('an element already playing is handed over at once, and the page signal ends it', () => {
		const store = configured();
		const page = new AbortController();
		const observe = vi.fn();

		store.getState().playQueue(release);
		observeMediaElement(store, observe, page.signal);
		page.abort();

		expect(observe).toHaveBeenCalledExactlyOnceWith(fake.engine.element(), expect.any(AbortSignal));
		expect((observe.mock.calls[0]?.[1] as AbortSignal).aborted).toBe(true);
	});
});
