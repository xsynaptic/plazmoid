import { createMemoryStorage } from '@xsynaptic/plazmoid-core';
import { describe, expect, test } from 'vitest';

import { panelOpenStorageKey } from '#constants.ts';
import { createViewStore } from '#view/view-store.ts';

describe('time mode', () => {
	test('starts from the mode handed in, so a loaded preference reaches the clock', () => {
		const store = createViewStore({ storage: createMemoryStorage(), timeMode: 'remaining' });

		store.getState().toggleTimeMode();

		expect(store.getState().timeMode).toBe('elapsed');
	});
});

describe('panel state', () => {
	test('persists the open state and restores it on reload', () => {
		const storage = createMemoryStorage();

		createViewStore({ storage }).getState().togglePanel();

		expect(storage.getItem(panelOpenStorageKey)).toBe('true');

		const restored = createViewStore({ storage });

		expect(restored.getState().isPanelOpen).toBe(true);
	});

	test('starts from a zoom between two steps, so a wheel zoom survives a reload', () => {
		expect(
			createViewStore({ panelPxPerSecond: 83.25, storage: createMemoryStorage() }).getState()
				.panelPxPerSecond,
		).toBe(83.25);
	});

	test.each([19, 241, NaN])(
		'ignores a zoom of %s handed in, outside the ladder',
		(panelPxPerSecond) => {
			expect(
				createViewStore({ panelPxPerSecond, storage: createMemoryStorage() }).getState()
					.panelPxPerSecond,
			).toBe(70);
		},
	);

	test('steps from between two steps to the nearest one in that direction', () => {
		const store = createViewStore({ storage: createMemoryStorage() });

		store.getState().setPanelZoom(83.25);
		store.getState().zoomPanel(1);
		expect(store.getState().panelPxPerSecond).toBe(105);

		store.getState().setPanelZoom(83.25);
		store.getState().zoomPanel(-1);
		expect(store.getState().panelPxPerSecond).toBe(70);

		store.getState().setPanelZoom(239);
		store.getState().zoomPanel(1);
		expect(store.getState().panelPxPerSecond).toBe(240);
	});
});

describe('waveform theme', () => {
	const waveformThemes = [
		{ label: 'Spectral', name: 'spectral' },
		{ label: 'Magma', name: 'magma' },
	];

	test.each(['', undefined])(
		'clears the theme for %j without a list, as before themes had one',
		(theme) => {
			const store = createViewStore({ storage: createMemoryStorage(), waveformTheme: 'magma' });

			store.getState().setWaveformTheme(theme);

			expect(store.getState().waveformTheme).toBeUndefined();
		},
	);

	test.each(['retired', '', undefined])(
		'falls back to the first listed theme for %j, so the root never lacks a theme a swatch can draw',
		(theme) => {
			const store = createViewStore({
				storage: createMemoryStorage(),
				waveformTheme: theme,
				waveformThemes,
			});

			expect(store.getState().waveformTheme).toBe('spectral');

			store.getState().setWaveformTheme('magma');
			store.getState().setWaveformTheme(theme);

			expect(store.getState().waveformTheme).toBe('spectral');
		},
	);

	test("keeps a listed theme handed in, rather than resetting the listener's pick to the first", () => {
		expect(
			createViewStore({
				storage: createMemoryStorage(),
				waveformTheme: 'magma',
				waveformThemes,
			}).getState().waveformTheme,
		).toBe('magma');
	});
});

describe('scrub preview', () => {
	test('keeps the exact position and writes only when it moves', () => {
		const store = createViewStore({ storage: createMemoryStorage() });
		const written: Array<number | undefined> = [];

		store.subscribe((state) => {
			written.push(state.scrubPreviewSeconds);
		});
		for (const seconds of [65.2, 65.2, 65.9, undefined, undefined]) {
			store.getState().setScrubPreview(seconds);
		}

		expect(written).toStrictEqual([65.2, 65.9, undefined]);
	});
});
