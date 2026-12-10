import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createMemoryStorage } from '#lib/storage.ts';
import { createWritablePlayerStore } from '#store/player-store.ts';
import {
	configured,
	fake,
	persisted,
	release,
	resetEngine,
	testStorage,
} from '#test/player-store.ts';

beforeEach(resetEngine);

describe('volume', () => {
	test('clamps to the 0..1 range', () => {
		const store = configured();

		store.getState().setVolume(1.5);
		expect(store.getState().volume).toBe(1);

		store.getState().setVolume(-0.2);
		expect(store.getState().volume).toBe(0);
	});

	test('mutes through the engine without touching the level it holds', () => {
		const store = configured();

		store.getState().playQueue(release, 'a');
		store.getState().setVolume(0.7);

		store.getState().toggleMuted();
		expect(store.getState()).toMatchObject({ isMuted: true, volume: 0.7 });
		expect(fake.engine.setMuted).toHaveBeenLastCalledWith(true);
		expect(fake.engine.setVolume).toHaveBeenLastCalledWith(0.7);

		store.getState().toggleMuted();
		expect(store.getState()).toMatchObject({ isMuted: false, volume: 0.7 });
		expect(fake.engine.setMuted).toHaveBeenLastCalledWith(false);
		expect(fake.engine.setVolume).toHaveBeenLastCalledWith(0.7);
	});

	test('unmutes a level of zero into a quarter, dragged there or muted there', () => {
		const store = configured();

		store.getState().setVolume(0);
		store.getState().toggleMuted();
		expect(store.getState()).toMatchObject({ isMuted: false, volume: 0.25 });

		store.getState().toggleMuted();
		store.getState().setVolume(0);
		store.getState().toggleMuted();
		expect(store.getState()).toMatchObject({ isMuted: false, volume: 0.25 });
	});

	test('raising the level while muted unmutes at that level', () => {
		const store = configured();

		store.getState().setVolume(0.7);
		store.getState().toggleMuted();
		store.getState().setVolume(0.2);

		expect(store.getState()).toMatchObject({ isMuted: false, volume: 0.2 });
	});

	test('a mute handed in unmutes to the level handed in, not to a quarter', () => {
		const store = createWritablePlayerStore({
			createEngine: fake.createEngine,
			isMuted: true,
			storage: createMemoryStorage(),
			volume: 0.3,
		});

		expect(store.getState()).toMatchObject({ isMuted: true, volume: 0.3 });

		store.getState().toggleMuted();
		expect(store.getState()).toMatchObject({ isMuted: false, volume: 0.3 });
	});

	test('clamps a volume handed in from outside the 0..1 range, so a hand-edited value cannot overdrive the element', () => {
		const store = createWritablePlayerStore({
			createEngine: fake.createEngine,
			storage: createMemoryStorage(),
			volume: 4,
		});

		expect(store.getState().volume).toBe(1);
	});

	test('writes no preference to storage, so a site adapter is the only place one is kept', () => {
		vi.useFakeTimers();

		const setItem = vi.spyOn(testStorage, 'setItem');

		try {
			const store = persisted();

			store.getState().setVolume(0.3);
			store.getState().toggleMuted();
			vi.runAllTimers();
			window.dispatchEvent(new Event('pagehide'));

			expect(setItem).not.toHaveBeenCalled();
		} finally {
			setItem.mockRestore();
			vi.useRealTimers();
		}
	});
});
