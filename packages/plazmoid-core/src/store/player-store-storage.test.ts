import { beforeEach, describe, expect, test } from 'vitest';

import { createLocalStorage } from '#lib/storage.ts';
import { createPlayerStore } from '#store/player-store.ts';
import { fake, persisted, release, resetEngine } from '#test/player-store.ts';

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

	test('stores on one origin under different namespaces keep their own queue', () => {
		const first = createPlayerStore({
			createEngine: fake.createEngine,
			storage: createLocalStorage('first'),
		});

		first.getState().loadQueue(release);

		try {
			expect(
				createPlayerStore({
					createEngine: fake.createEngine,
					storage: createLocalStorage('second'),
				}).getState().queue,
			).toHaveLength(0);
			expect(
				createPlayerStore({
					createEngine: fake.createEngine,
					storage: createLocalStorage('first'),
				}).getState().queue,
			).toHaveLength(3);
		} finally {
			localStorage.clear();
		}
	});
});
