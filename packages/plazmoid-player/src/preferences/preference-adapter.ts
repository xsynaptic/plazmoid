import type { PlayerTimeMode } from '#types.ts';

export interface PlayerPreferences {
	isMuted?: boolean;
	panelPxPerSecond?: number;
	timeMode?: PlayerTimeMode;
	volume?: number;
	waveformTheme?: string | undefined;
}

export interface PreferenceAdapter {
	load: () => PlayerPreferences | Promise<PlayerPreferences>;
	// A network save needs `keepalive`, since the last one goes out on `pagehide`
	save: (changes: PlayerPreferences) => void;
}
