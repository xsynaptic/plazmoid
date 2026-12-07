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

export const localPreferences: PreferenceAdapter = {
	load: () =>
		toPlayerPreferences({
			isMuted: readFlag(mutedStorageKey),
			panelPxPerSecond: readNumber(panelZoomStorageKey),
			timeMode: readStored(undefined, timeModeStorageKey),
			volume: readNumber(volumeStorageKey),
			waveformTheme: readStored(undefined, waveformThemeStorageKey),
		}),

	save: (changes) => {
		const { isMuted, panelPxPerSecond, timeMode, volume } = changes;

		if (isMuted !== undefined) writeStored(undefined, mutedStorageKey, String(isMuted));
		if (panelPxPerSecond !== undefined) {
			writeStored(undefined, panelZoomStorageKey, String(panelPxPerSecond));
		}
		if (timeMode !== undefined) writeStored(undefined, timeModeStorageKey, timeMode);
		if (volume !== undefined) writeStored(undefined, volumeStorageKey, String(volume));
		if ('waveformTheme' in changes) writeWaveformTheme(changes.waveformTheme);
	},
};

function readFlag(key: string): boolean | undefined {
	const stored = readStored(undefined, key);
	if (stored === undefined) return undefined;

	return stored === 'true';
}

function readNumber(key: string): number | undefined {
	const stored = readStored(undefined, key);
	if (stored === undefined) return undefined;

	return Number(stored);
}

function writeWaveformTheme(theme: string | undefined): void {
	if (theme === undefined) {
		removeStored(undefined, waveformThemeStorageKey);
		return;
	}

	writeStored(undefined, waveformThemeStorageKey, theme);
}
