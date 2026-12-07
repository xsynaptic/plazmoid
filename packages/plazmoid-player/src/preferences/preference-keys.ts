import type { PlayerStore } from '@xsynaptic/plazmoid-core';

import type { PlayerPreferences } from '#preferences/preference-adapter.ts';
import type { ViewState } from '#view/view-store.ts';

export const playerStorePreferenceKeys = ['isMuted', 'volume'] as const satisfies ReadonlyArray<
	keyof PlayerPreferences & keyof PlayerStore
>;

export const viewStorePreferenceKeys = [
	'panelPxPerSecond',
	'timeMode',
	'waveformTheme',
] as const satisfies ReadonlyArray<keyof PlayerPreferences & keyof ViewState>;

// Keeps a key whose value is `undefined`, so a theme cleared to none still reaches the adapter
export function pickPreferences<Key extends keyof PlayerPreferences>(
	source: PlayerPreferences,
	keys: ReadonlyArray<Key>,
): Pick<PlayerPreferences, Key> {
	const picked: PlayerPreferences = {};

	for (const key of keys) {
		if (Object.hasOwn(source, key)) picked[key] = source[key];
	}

	return picked;
}
