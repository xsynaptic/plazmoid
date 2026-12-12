import {
	createLocalStorage,
	createMemoryStorage,
	createPlayerStore,
} from '@xsynaptic/plazmoid-core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { PlayerPreferences, PreferenceAdapter } from '#preferences/preference-adapter.ts';
import type { ViewStoreOptions } from '#view/view-store.ts';

import { volumeStorageKey } from '#constants.ts';
import { bindPreferences } from '#preferences/bind-preferences.ts';
import { loadPreferences } from '#preferences/load-preferences.ts';
import { createLocalPreferences } from '#preferences/local-preferences.ts';
import { createViewStore } from '#view/view-store.ts';

const listeners: Array<{
	parameters: Parameters<EventTarget['addEventListener']>;
	target: EventTarget;
}> = [];

function bound(initial: Pick<ViewStoreOptions, 'waveformThemes'> & PlayerPreferences = {}) {
	const { isMuted, panelPxPerSecond, timeMode, volume, waveformTheme, waveformThemes } = initial;
	const save = vi.fn<PreferenceAdapter['save']>();
	const store = createPlayerStore({ isMuted, storage: createMemoryStorage(), volume });
	const view = createViewStore({
		panelPxPerSecond,
		storage: createMemoryStorage(),
		timeMode,
		waveformTheme,
		waveformThemes,
	});

	bindPreferences(store, view, { load: () => ({}), save });

	return { save, store, view };
}

function hidePage(): void {
	const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

	document.dispatchEvent(new Event('visibilitychange'));
	visibility.mockRestore();
}

beforeEach(() => {
	vi.useFakeTimers();

	for (const target of [document, window] satisfies Array<EventTarget>) {
		const addEventListener = target.addEventListener.bind(target);

		vi.spyOn(target, 'addEventListener').mockImplementation((...parameters) => {
			listeners.push({ parameters, target });
			addEventListener(...parameters);
		});
	}
});

afterEach(() => {
	for (const { parameters, target } of listeners.splice(0)) {
		target.removeEventListener(...parameters);
	}

	vi.useRealTimers();
	localStorage.clear();
});

describe('bindPreferences', () => {
	test('saves nothing for the values the stores started from, so a loaded value is not saved back', () => {
		const { save } = bound({
			isMuted: true,
			panelPxPerSecond: 105,
			timeMode: 'remaining',
			volume: 0.4,
			waveformTheme: 'retired',
			waveformThemes: [{ label: 'Spectral', name: 'spectral' }],
		});

		vi.runAllTimers();
		hidePage();

		expect(save).not.toHaveBeenCalled();
	});

	test('saves only the field that changed, so a default never overwrites a field the account lacks', () => {
		const { save, view } = bound();

		view.getState().toggleTimeMode();
		vi.runAllTimers();

		expect(save).toHaveBeenCalledExactlyOnceWith({ timeMode: 'remaining' });
	});

	test('saves a theme cleared to none as an explicit `undefined`, so the adapter can remove it', () => {
		const { save, view } = bound({ waveformTheme: 'magma' });

		view.getState().setWaveformTheme(undefined);
		vi.runAllTimers();

		expect(save.mock.calls).toStrictEqual([[{ waveformTheme: undefined }]]);
	});

	test('saves a volume drag once, after it ends, rather than every 250 ms of it', () => {
		const { save, store } = bound();

		for (let step = 1; step <= 10; step += 1) {
			store.getState().setVolume(step / 20);
			vi.advanceTimersByTime(100);
		}

		expect(save).not.toHaveBeenCalled();

		vi.advanceTimersByTime(150);

		expect(save).toHaveBeenCalledExactlyOnceWith({ volume: 0.5 });
	});

	test('keeps every field changed inside one window, so a later change never drops an earlier one', () => {
		const { save, store, view } = bound();

		store.getState().setVolume(0.3);
		view.getState().setPanelZoom(105);
		store.getState().toggleMuted();
		vi.runAllTimers();

		expect(save).toHaveBeenCalledExactlyOnceWith({
			isMuted: true,
			panelPxPerSecond: 105,
			volume: 0.3,
		});
	});

	test.each([
		['going hidden', hidePage],
		[
			'pagehide',
			() => {
				window.dispatchEvent(new Event('pagehide'));
			},
		],
	])(
		'flushes a pending save on %s, so a tab closed inside the delay keeps the change',
		(_, leave) => {
			const { save, store } = bound();

			store.getState().setVolume(0.3);
			leave();

			expect(save).toHaveBeenCalledExactlyOnceWith({ volume: 0.3 });

			vi.runAllTimers();

			expect(save).toHaveBeenCalledOnce();
		},
	);

	test('calls save on its adapter, so a class-based adapter can reach its own fields', () => {
		class AccountPreferences implements PreferenceAdapter {
			saved: Array<PlayerPreferences> = [];

			load(): PlayerPreferences {
				return {};
			}

			save(changes: PlayerPreferences): void {
				this.saved.push(changes);
			}
		}

		const adapter = new AccountPreferences();
		const store = createPlayerStore({ storage: createMemoryStorage() });

		bindPreferences(store, createViewStore({ storage: createMemoryStorage() }), adapter);
		store.getState().setVolume(0.3);
		vi.runAllTimers();

		expect(adapter.saved).toStrictEqual([{ volume: 0.3 }]);
	});

	test('reports a save that throws, and still saves the next change', () => {
		const reportError = vi.fn();
		const failure = new Error('offline');

		vi.stubGlobal('reportError', reportError);

		const { save, store } = bound();

		save.mockImplementationOnce(() => {
			throw failure;
		});
		store.getState().setVolume(0.3);
		vi.runAllTimers();
		store.getState().setVolume(0.6);
		vi.runAllTimers();

		expect(reportError).toHaveBeenCalledExactlyOnceWith(failure);
		expect(save).toHaveBeenLastCalledWith({ volume: 0.6 });
	});
});

describe('loadPreferences', () => {
	const storage = createMemoryStorage();

	beforeEach(() => {
		storage.setItem(volumeStorageKey, '0.4');
	});

	test('starts from local values when the load runs past a second, and ignores its late answer', async () => {
		const late = Promise.withResolvers<PlayerPreferences>();
		const loaded = loadPreferences({ load: () => late.promise, save: vi.fn() }, storage);

		await vi.advanceTimersByTimeAsync(1000);
		late.resolve({ volume: 0.9 });

		await expect(loaded).resolves.toStrictEqual({ volume: 0.4 });
	});

	test('starts from local values when the load throws synchronously, and reports it', async () => {
		const reportError = vi.fn();
		const failure = new Error('No session');

		vi.stubGlobal('reportError', reportError);

		const loaded = loadPreferences(
			{
				load: () => {
					throw failure;
				},
				save: vi.fn(),
			},
			storage,
		);

		await expect(loaded).resolves.toStrictEqual({ volume: 0.4 });
		expect(reportError).toHaveBeenCalledExactlyOnceWith(failure);
	});

	test('drops a bad field alone and keeps the others', async () => {
		const loaded = loadPreferences(
			{
				load: () =>
					Promise.resolve({
						isMuted: 'yes',
						panelPxPerSecond: 999,
						timeMode: 'remaining',
						volume: 0.7,
						waveformTheme: 42,
					} as unknown as PlayerPreferences),
				save: vi.fn(),
			},
			storage,
		);

		await expect(loaded).resolves.toStrictEqual({ timeMode: 'remaining', volume: 0.7 });
	});
});

describe('createLocalPreferences', () => {
	const localPreferences = createLocalPreferences(createLocalStorage('site'));

	test('reads every key the release before it wrote, spelled out, so a renamed key fails here rather than losing a setting', () => {
		localStorage.setItem('pzm-site-muted', 'true');
		localStorage.setItem('pzm-site-panel-zoom', '83.25');
		localStorage.setItem('pzm-site-time-mode', 'remaining');
		localStorage.setItem('pzm-site-volume', '0.3');
		localStorage.setItem('pzm-site-waveform-theme', 'magma');

		expect(localPreferences.load()).toStrictEqual({
			isMuted: true,
			panelPxPerSecond: 83.25,
			timeMode: 'remaining',
			volume: 0.3,
			waveformTheme: 'magma',
		});
	});

	test('writes only the fields it is handed, and removes a cleared theme', () => {
		localStorage.setItem('pzm-site-volume', '0.3');
		localStorage.setItem('pzm-site-waveform-theme', 'magma');

		localPreferences.save({ timeMode: 'remaining', waveformTheme: undefined });

		expect(localStorage.getItem('pzm-site-volume')).toBe('0.3');
		expect(localStorage.getItem('pzm-site-time-mode')).toBe('remaining');
		expect(localStorage.getItem('pzm-site-waveform-theme')).toBeNull();
	});
});
