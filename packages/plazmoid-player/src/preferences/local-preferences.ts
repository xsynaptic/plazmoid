import type { PlayerStorage } from '@xsynaptic/plazmoid-core/boot';

import { readStored, removeStored, writeStored } from '@xsynaptic/plazmoid-core/boot';

import type { PreferenceAdapter } from '#preferences/preference-adapter.ts';

import {
	mutedStorageKey,
	panelZoomStorageKey,
	timeModeStorageKey,
	volumeStorageKey,
	waveformThemeStorageKey,
} from '#constants.ts';
import { toPlayerPreferences } from '#preferences/to-player-preferences.ts';

export function createLocalPreferences(storage: PlayerStorage): PreferenceAdapter {
	return {
		load: () =>
			toPlayerPreferences({
				isMuted: readFlag(storage, mutedStorageKey),
				panelPxPerSecond: readNumber(storage, panelZoomStorageKey),
				timeMode: readStored(storage, timeModeStorageKey),
				volume: readNumber(storage, volumeStorageKey),
				waveformTheme: readStored(storage, waveformThemeStorageKey),
			}),

		save: (changes) => {
			const { isMuted, panelPxPerSecond, timeMode, volume } = changes;

			if (isMuted !== undefined) writeStored(storage, mutedStorageKey, String(isMuted));
			if (panelPxPerSecond !== undefined) {
				writeStored(storage, panelZoomStorageKey, String(panelPxPerSecond));
			}
			if (timeMode !== undefined) writeStored(storage, timeModeStorageKey, timeMode);
			if (volume !== undefined) writeStored(storage, volumeStorageKey, String(volume));
			if ('waveformTheme' in changes) writeWaveformTheme(storage, changes.waveformTheme);
		},
	};
}

function readFlag(storage: PlayerStorage, key: string): boolean | undefined {
	const stored = readStored(storage, key);
	if (stored === undefined) return undefined;

	return stored === 'true';
}

function readNumber(storage: PlayerStorage, key: string): number | undefined {
	const stored = readStored(storage, key);
	if (stored === undefined) return undefined;

	return Number(stored);
}

function writeWaveformTheme(storage: PlayerStorage, theme: string | undefined): void {
	if (theme === undefined) {
		removeStored(storage, waveformThemeStorageKey);
		return;
	}

	writeStored(storage, waveformThemeStorageKey, theme);
}
