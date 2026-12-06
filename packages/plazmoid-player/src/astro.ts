import type {
	PageControls,
	PlaybackEvent,
	PlayerPress,
	PlayerStoreApi,
	PlayerUrls,
} from '@xsynaptic/plazmoid-core';

import { holdPresses, isPlayerActionable } from '@xsynaptic/plazmoid-core/boot';

import type { PlayerOptions } from '#elements/create-player.ts';
import type { PlayerRoot } from '#elements/player-root.ts';
import type { LazyModuleError } from '#lib/lazy-module.ts';
import type { TrackMenuRequest } from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { bindAstroRouter, loadPersistedStylesheet } from '#lib/astro-router.ts';

export interface AstroPlayer {
	controls: PageControls;
	root: PlayerRoot;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

export interface AstroPlayerConfig {
	load?: () => Promise<AstroPlayerHooks>;
	player: Omit<PlayerOptions, 'onPress' | 'onTrackMenu' | 'store' | 'view'>;
	seekSeconds?: number;
	stylesheetUrl: string;
	urls: (store: PlayerStoreApi) => PlayerUrls;
}

export interface AstroPlayerHooks {
	onEvent?: (event: PlaybackEvent | PlayerEvent) => void;
	onPress?: (press: PlayerPress) => void;
	onReady?: (player: AstroPlayer) => void;
	onTrackMenu?: (request: TrackMenuRequest) => void;
}

export interface PlayerEvent {
	chunk: string;
	kind: 'chunk-failed';
	reason: 'import' | 'offline';
}

const hostSelector = '[data-pzm-host]';

const idleFallbackMs = 200;

const started = new WeakSet<Element>();

export function startAstroPlayer(
	configure: (host: Element, data: unknown) => AstroPlayerConfig,
): void {
	const start = async (): Promise<void> => {
		const host = document.querySelector(hostSelector);
		if (!host || started.has(host) || !isPlayerActionable(document)) return;

		// Marked before parsing, so a script that fails is reported once, not on every navigation
		started.add(host);

		try {
			await mountPlayer(host, configure(host, readHostData(host)));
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
	{ load, player, seekSeconds, stylesheetUrl, urls }: AstroPlayerConfig,
): Promise<void> {
	const presses = holdPresses(document);
	const stylesheet = loadPersistedStylesheet(stylesheetUrl);

	await Promise.race([whenIdle(), presses.pressed]);

	const [
		,
		core,
		{ createPlayer, createViewStore, LazyModuleError: chunkError },
		{ onEvent, onPress, onReady, onTrackMenu },
	] = await Promise.all([
		stylesheet,
		import('@xsynaptic/plazmoid-core'),
		import('#index.ts'),
		loadHooks(load),
	]);

	const store = core.createPlayerStore();
	const view = createViewStore();

	store.getState().configure({ seekSeconds, urls: urls(store) });
	if (onEvent) {
		const send = core.guarded(onEvent);

		core.bindPlaybackEvents(store, send);
		bindChunkEvents(chunkError, send);
	}

	const root = createPlayer({
		...player,
		...(onPress ? { onPress } : {}),
		...(onTrackMenu ? { onTrackMenu } : {}),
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
		if (typeof requestIdleCallback === 'function') {
			requestIdleCallback(() => {
				resolve();
			});
			return;
		}

		setTimeout(resolve, idleFallbackMs);
	});
}
