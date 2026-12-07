import type { PlayerPreferences } from '#preferences/preference-adapter.ts';
import type { PlayerTimeMode } from '#types.ts';

import { isPanelZoom } from '#view/zoom-levels.ts';

export function toPlayerPreferences(value: unknown): PlayerPreferences {
	if (typeof value !== 'object' || value === null) return {};

	const { isMuted, panelPxPerSecond, timeMode, volume, waveformTheme } = value as Partial<
		Record<keyof PlayerPreferences, unknown>
	>;
	const preferences: PlayerPreferences = {};

	if (typeof isMuted === 'boolean') preferences.isMuted = isMuted;
	if (isZoom(panelPxPerSecond)) preferences.panelPxPerSecond = panelPxPerSecond;
	if (isTimeMode(timeMode)) preferences.timeMode = timeMode;
	if (isVolume(volume)) preferences.volume = volume;
	if (typeof waveformTheme === 'string') preferences.waveformTheme = waveformTheme;

	return preferences;
}

function isTimeMode(value: unknown): value is PlayerTimeMode {
	return value === 'elapsed' || value === 'remaining';
}

function isVolume(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isZoom(value: unknown): value is number {
	return typeof value === 'number' && isPanelZoom(value);
}
