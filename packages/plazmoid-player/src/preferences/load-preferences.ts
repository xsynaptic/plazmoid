import type { PlayerStorage } from '@xsynaptic/plazmoid-core/boot';

import type { PlayerPreferences, PreferenceAdapter } from '#preferences/preference-adapter.ts';

import { createLocalPreferences } from '#preferences/local-preferences.ts';
import { toPlayerPreferences } from '#preferences/to-player-preferences.ts';

const loadTimeoutMs = 1000;

export async function loadPreferences(
	adapter: PreferenceAdapter,
	storage: PlayerStorage,
): Promise<PlayerPreferences> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timedOut = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => {
			resolve(undefined);
		}, loadTimeoutMs);
	});

	try {
		const loaded: unknown = await Promise.race([adapter.load(), timedOut]);
		if (loaded !== undefined && loaded !== null) return toPlayerPreferences(loaded);
	} catch (error) {
		reportError(error);
	} finally {
		clearTimeout(timer);
	}

	return createLocalPreferences(storage).load();
}
