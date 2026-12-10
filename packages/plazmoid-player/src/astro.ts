import type {
	PageControls,
	PlaybackEvent,
	PlayerPress,
	PlayerStorage,
	PlayerStoreApi,
	PlayerStoreOptions,
	PlayerUrls,
} from '@xsynaptic/plazmoid-core';

import { createLocalStorage, holdPresses, isPlayerActionable } from '@xsynaptic/plazmoid-core/boot';

import type { PlayerOptions } from '#elements/create-player.ts';
import type { PlayerRoot } from '#elements/player-root.ts';
import type { LazyModuleError } from '#lib/lazy-module.ts';
import type { PreferenceAdapter } from '#preferences/preference-adapter.ts';
import type { WaveformTheme } from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { bindAstroRouter, loadPersistedStylesheet } from '#lib/astro-router.ts';
import { requestIdle } from '#lib/request-idle.ts';
import { loadPreferences } from '#preferences/load-preferences.ts';
import { createLocalPreferences } from '#preferences/local-preferences.ts';
import {
	pickPreferences,
	playerStorePreferenceKeys,
	viewStorePreferenceKeys,
} from '#preferences/preference-keys.ts';

export interface AstroPlayer {
	controls: PageControls;
	root: PlayerRoot;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

// The metadata parsers sit here rather than in `load()`, so a rejected load never leaves a store taking unparsed metadata
export type AstroPlayerConfig = Omit<
	PlayerStoreOptions,
	'createEngine' | 'isMuted' | 'storage' | 'volume'
> & {
	load?: () => Promise<AstroPlayerHooks>;
	player: Omit<PlayerOptions, 'store' | 'view' | HookOption>;
	preferences?: PreferenceAdapter;
	seekSeconds?: number;
	stylesheetUrl: string;
	urls: (store: PlayerStoreApi) => PlayerUrls;
	waveformThemes?: ReadonlyArray<WaveformTheme>;
};

export interface AstroPlayerHooks extends Pick<PlayerOptions, Exclude<HookOption, 'onPress'>> {
	onEvent?: (event: PlaybackEvent | PlayerEvent) => void;
	onPress?: (press: PlayerPress) => void;
	onReady?: (player: AstroPlayer) => void;
}

export interface PlayerEvent {
	chunk: string;
	kind: 'chunk-failed';
	reason: 'import' | 'offline';
}

// Behind `load()`, so a site's code for them stays off the eager path
type HookOption =
	| 'onPress'
	| 'onTrackMenu'
	| 'panelControls'
	| 'queueHeader'
	| 'renderCueMetadata'
	| 'renderTrackMetadata';

const hostSelector = '[data-pzm-host]';

const parserKeys = ['parseCueMetadata', 'parseTrackMetadata'];

const started = new WeakSet<Element>();

export function startAstroPlayer(
	namespace: string,
	configure: (host: Element, data: unknown) => AstroPlayerConfig,
): void {
	const storage = createLocalStorage(namespace);
	const start = async (): Promise<void> => {
		const host = document.querySelector(hostSelector);
		if (!host || started.has(host) || !isPlayerActionable(document, storage)) return;

		// Marked before parsing, so a script that fails is reported once, not on every navigation
		started.add(host);

		try {
			await mountPlayer(host, configure(host, readHostData(host)), storage);
		} catch (error) {
			reportError(error);
		}
	};

	void start();
	document.addEventListener('astro:page-load', () => {
		void start();
	});
}

async function mountPlayer(
	host: Element,
	config: AstroPlayerConfig,
	storage: PlayerStorage,
): Promise<void> {
	const {
		load,
		player,
		preferences = createLocalPreferences(storage),
		seekSeconds,
		stylesheetUrl,
		urls,
		waveformThemes,
	} = config;
	const presses = holdPresses(document);
	const stylesheet = loadPersistedStylesheet(stylesheetUrl);

	await Promise.race([whenIdle(), presses.pressed]);

	const [
		,
		core,
		{ bindPreferences, createPlayer, createViewStore, LazyModuleError: chunkError },
		{ onEvent, onPress, onReady, ...rendered },
		loadedPreferences,
	] = await Promise.all([
		stylesheet,
		import('@xsynaptic/plazmoid-core'),
		import('#index.ts'),
		loadHooks(load),
		loadPreferences(preferences, storage),
	]);

	const store = core.createPlayerStore({
		...metadataParsers(config),
		...pickPreferences(loadedPreferences, playerStorePreferenceKeys),
		storage,
	});
	const view = createViewStore({
		...pickPreferences(loadedPreferences, viewStorePreferenceKeys),
		storage,
		waveformThemes,
	});

	bindPreferences(store, view, preferences);

	store.getState().configure({ seekSeconds, urls: urls(store) });
	if (onEvent) {
		const send = core.guarded(onEvent);

		core.bindPlaybackEvents(store, send);
		bindChunkEvents(chunkError, send);
	}

	const root = createPlayer({
		...player,
		...rendered,
		...(onPress ? { onPress } : {}),
		store,
		view,
	});

	host.append(root);

	const controls = core.bindPageControls(store, document, { onPress });

	presses.release();
	bindAstroRouter(view, controls);
	// Once per document, since Safari reconnects the persisted root on every navigation and a root's binding would clear the lock screen each time
	core.bindMediaSession(store, { onPress });
	onReady?.({ controls, root, store, view });
}

// A failed chunk reaches the host only through `reportError`, which fires `error` on the window
function bindChunkEvents(
	chunkError: typeof LazyModuleError,
	send: (event: PlayerEvent) => void,
): void {
	window.addEventListener('error', ({ error }: ErrorEvent) => {
		if (error instanceof chunkError) {
			send({ chunk: error.chunk, kind: 'chunk-failed', reason: error.reason });
		}
	});
}

// Only the parsers, so another key in a site's config never reaches the store; untyped here, since nothing is registered in this package
function metadataParsers(config: AstroPlayerConfig): object {
	return Object.fromEntries(
		parserKeys.flatMap((key) => {
			const parse: unknown = Reflect.get(config, key);

			return typeof parse === 'function' ? [[key, parse]] : [];
		}),
	);
}

function readHostData(host: Element): unknown {
	const script = host.querySelector(':scope > script[type="application/json"]');
	if (!script) return undefined;

	const data: unknown = JSON.parse(script.textContent);

	return data;
}

async function loadHooks(load: AstroPlayerConfig['load']): Promise<AstroPlayerHooks> {
	if (!load) return {};

	try {
		return await load();
	} catch (error) {
		reportError(error);
		return {};
	}
}

function whenIdle(): Promise<void> {
	return new Promise((resolve) => {
		requestIdle(resolve);
	});
}
