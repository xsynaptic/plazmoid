import { createMemoryStorage } from '@xsynaptic/plazmoid-core';
import { afterEach, describe, expect, test } from 'vitest';

import {
	panelOpenStorageKey,
	panelZoomStorageKey,
	timeModeStorageKey,
	waveformThemeStorageKey,
} from '#constants.ts';
import { createViewStore } from '#view/view-store.ts';

afterEach(() => {
	localStorage.clear();
});

describe('time mode', () => {
	test('persists the choice and restores it on reload', () => {
		createViewStore().getState().toggleTimeMode();

		expect(localStorage.getItem(timeModeStorageKey)).toBe('remaining');

		const restored = createViewStore();

		expect(restored.getState().timeMode).toBe('remaining');
	});

	test('ignores a stored value that is not a mode', () => {
		localStorage.setItem(timeModeStorageKey, 'sideways');

		const store = createViewStore();

		expect(store.getState().timeMode).toBe('elapsed');
	});
});

describe('panel state', () => {
	test('persists the open state and restores it on reload', () => {
		createViewStore().getState().togglePanel();

		expect(localStorage.getItem(panelOpenStorageKey)).toBe('true');

		const restored = createViewStore();

		expect(restored.getState().isPanelOpen).toBe(true);
	});

	test('persists the zoom step and restores it on reload', () => {
		createViewStore().getState().zoomPanel(1);

		expect(localStorage.getItem(panelZoomStorageKey)).toBe('105');

		const restored = createViewStore();

		expect(restored.getState().panelPxPerSecond).toBe(105);
	});

	test('persists a zoom between two steps and restores it on reload', () => {
		createViewStore().getState().setPanelZoom(83.25);

		expect(localStorage.getItem(panelZoomStorageKey)).toBe('83.25');
		expect(createViewStore().getState().panelPxPerSecond).toBe(83.25);
	});

	test.each(['19', '241', 'wide'])('ignores a stored zoom of %s, outside the ladder', (stored) => {
		localStorage.setItem(panelZoomStorageKey, stored);

		expect(createViewStore().getState().panelPxPerSecond).toBe(70);
	});

	test('steps from between two steps to the nearest one in that direction', () => {
		const store = createViewStore();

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
	test('persists the choice and restores it on reload', () => {
		createViewStore().getState().setWaveformTheme('magma');

		expect(localStorage.getItem(waveformThemeStorageKey)).toBe('magma');
		expect(createViewStore().getState().waveformTheme).toBe('magma');
	});

	test.each(['', undefined])('removes the stored choice for %j', (theme) => {
		const store = createViewStore();

		store.getState().setWaveformTheme('magma');
		store.getState().setWaveformTheme(theme);

		expect(store.getState().waveformTheme).toBeUndefined();
		expect(localStorage.getItem(waveformThemeStorageKey)).toBeNull();
	});
});

describe('scrub preview', () => {
	test('writes once per whole second a held finger crosses', () => {
		const store = createViewStore({ storage: createMemoryStorage() });
		const written: Array<number | undefined> = [];

		store.subscribe((state) => {
			written.push(state.scrubPreviewSeconds);
		});
		for (const seconds of [65.2, 65.9, 66.1, undefined, undefined]) {
			store.getState().setScrubPreview(seconds);
		}

		expect(written).toStrictEqual([65, 66, undefined]);
	});
});
