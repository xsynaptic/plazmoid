import { beforeEach, describe, expect, test, vi } from 'vitest';

import { queueStorageKey } from '#constants.ts';
import { createMemoryStorage } from '#lib/storage.ts';
import { createPlayerStore } from '#store/player-store.ts';
import {
	fake,
	makeTrack,
	persisted,
	release,
	resetEngine,
	storeQueue,
} from '#test/player-store.ts';

beforeEach(resetEngine);

describe('storage', () => {
	test('survives a browser where reaching for localStorage throws', () => {
		const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

		Object.defineProperty(globalThis, 'localStorage', {
			configurable: true,
			get() {
				throw new Error('SecurityError');
			},
		});

		try {
			const store = persisted();

			expect(() => {
				store.getState().loadQueue(release);
			}).not.toThrow();
			expect(store.getState().queue).toHaveLength(3);
		} finally {
			if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
		}
	});

	test('a store given its own storage neither reads nor writes localStorage', () => {
		vi.useFakeTimers();
		storeQueue(release, { currentIndex: 0, currentTimeSeconds: 42, isShuffling: false });

		const setItem = vi.spyOn(localStorage, 'setItem');
		const storage = createMemoryStorage();

		try {
			const store = createPlayerStore({ createEngine: fake.createEngine, storage });

			expect(store.getState().queue).toHaveLength(0);

			store.getState().loadQueue([makeTrack('x')]);
			vi.runAllTimers();

			expect(setItem).not.toHaveBeenCalled();
			expect(storage.getItem(queueStorageKey)).toBeDefined();
		} finally {
			setItem.mockRestore();
			vi.useRealTimers();
			localStorage.clear();
		}
	});
});
