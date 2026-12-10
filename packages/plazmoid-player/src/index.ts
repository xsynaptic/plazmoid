export { createPlayer } from '#elements/create-player.ts';
export type { PlayerOptions } from '#elements/create-player.ts';
export type { PlayerRoot } from '#elements/player-root.ts';
export { LazyModuleError } from '#lib/lazy-module.ts';
export { bindPreferences } from '#preferences/bind-preferences.ts';
export { createLocalPreferences } from '#preferences/local-preferences.ts';
export type { PlayerPreferences, PreferenceAdapter } from '#preferences/preference-adapter.ts';
export type {
	IconName,
	PanelControlsParts,
	PlayerIcon,
	PlayerIcons,
	PlayerLabels,
	QueueHeaderParts,
	TrackMenuOrigin,
	TrackMenuRequest,
	WaveformTheme,
} from '#types.ts';
export { createViewStore } from '#view/view-store.ts';
export type { ViewStore, ViewStoreApi, ViewStoreOptions } from '#view/view-store.ts';
