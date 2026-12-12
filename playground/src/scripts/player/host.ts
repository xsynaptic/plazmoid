import type {
	JsonRecord,
	PlaybackDiagnostic,
	PlayerPress,
	PlayerStoreApi,
	PlayerUrls,
	StreamSource,
	Track,
	TrackDetail,
} from '@xsynaptic/plazmoid-core';
import type {
	PanelControlsParts,
	QueueHeaderParts,
	TrackMenuOrigin,
	TrackMenuRequest,
	ViewStoreApi,
} from '@xsynaptic/plazmoid-player';
import type { AstroPlayerHooks } from '@xsynaptic/plazmoid-player/astro';
import type { AstroPlayer } from '@xsynaptic/plazmoid-player/astro';

import { startAstroPlayer } from '@xsynaptic/plazmoid-player/astro';
import { defaultIcons } from '@xsynaptic/plazmoid-player/icons';
import '@xsynaptic/plazmoid-player/icons.css';
import '@xsynaptic/plazmoid-player/theme.css';
import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';
import stylesheetUrl from '@xsynaptic/plazmoid-player/player.css?url';

import {
	devFixturePort,
	fixtureSeconds,
	seekSeconds,
	fixtureOrigin as suiteFixtureOrigin,
} from '../../../e2e/player/constants.ts';
import { writeFixtureWavedata } from '../../../e2e/player/fixture-wavedata.ts';

interface MenuRecord {
	origin: TrackMenuOrigin;
	trackId: string;
}

interface PlayerPage {
	diagnostics: Array<PlaybackDiagnostic>;
	finishExits: () => void;
	menuChoices: Array<string>;
	menuRequests: Array<MenuRecord>;
	presses: Array<PlayerPress>;
	releaseStreams: () => void;
	readonly resolveCount: number;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

declare global {
	interface Window {
		playerPage?: PlayerPage;
	}
}

const cuePoint = { artistLine: 'Cue Artist', startSeconds: 20, title: 'Cue Title' };

// One cell long enough to crowd its row, so a spec can see the title keep its share
const metadataOf = {
	long: { bpm: '174' },
	short: { bpm: '128 · progressive · extended remaster of the original pressing' },
} as const satisfies Record<keyof typeof fixtures, JsonRecord>;

const fixtures = {
	long: { durationMs: fixtureSeconds.long * 1000, title: 'Long fixture' },
	short: { durationMs: fixtureSeconds.short * 1000, title: 'Short fixture' },
} as const;

const streamTypes = {
	capital: 'audio/mp4; codecs="Opus"',
	lowercase: 'audio/mp4; codecs="opus"',
} as const;

const unplayableType = 'audio/x-unplayable';

const fixtureOrigin = import.meta.env.DEV
	? `http://localhost:${String(devFixturePort)}`
	: suiteFixtureOrigin;

const parameters = new URLSearchParams(location.search);

const streamBehaviours = ['audio', 'missing', 'garbage', 'hang', 'flaky', 'stalled'] as const;

const settings = {
	bindDelay: Number(parameters.get('bindDelay') ?? 0),
	hasFallback: parameters.has('fallback'),
	hasThemes: parameters.has('themes'),
	hasWaveform: parameters.has('waveform'),
	isCued: parameters.has('cued'),
	// Holds each dialog's exit until a spec finishes it, so a step lands mid-exit
	isExitHeld: parameters.has('heldExits'),
	isMenuEnabled: parameters.has('menu'),
	isPanelScreen: parameters.has('panelScreen'),
	// Off by default, so the stock page stays the proof that no setup is needed
	isRegions: parameters.has('regions'),
	// Holds stream answers until a spec releases them, so it can press buttons while a track is still loading
	isResolveHeld: parameters.has('held'),
	isStripScreen: parameters.has('stripScreen'),
	rows: (parameters.get('rows') ?? 'long,short').split(',').filter((row) => isFixture(row)),
	run: parameters.get('run') ?? 'manual',
	stream: readChoice('stream', streamBehaviours),
	type: readChoice('type', ['capital', 'lowercase']),
};

const wavedataFacts =
	settings.hasWaveform || settings.isCued
		? {
				long: writeFixtureWavedata(fixtureSeconds.long).facts,
				short: writeFixtureWavedata(fixtureSeconds.short).facts,
			}
		: undefined;

const streamRequests: Array<Track> = [];

const heldStreams: Array<() => void> = [];

const heldExits: Array<Animation> = [];

if (settings.isExitHeld) holdDialogExits();

const urls: PlayerUrls = {
	detail: (track) => Promise.resolve(detailOf(track)),
	// Counted, so a spec can tell a re-resolve from a first load
	stream: async (track) => {
		const { sources = [] } = track;

		streamRequests.push(track);

		if (settings.isResolveHeld) {
			await new Promise<void>((release) => {
				heldStreams.push(release);
			});
		}

		return { sources, status: 'ok' };
	},
};

function detailOf({ trackId }: Track): TrackDetail {
	const cuePoints = cuePointsOf(trackId);
	const waveform = waveformOf(trackId);

	return { ...(cuePoints ? { cuePoints } : {}), ...(waveform ? { waveform } : {}) };
}

function cuePointsOf(trackId: string): TrackDetail['cuePoints'] {
	if (trackId !== 'long' || !settings.isCued) return undefined;

	return [settings.isRegions ? { ...cuePoint, metadata: { bpm: '140' } } : cuePoint];
}

function waveformOf(trackId: string): TrackDetail['waveform'] {
	if (!wavedataFacts || !isFixture(trackId)) return undefined;

	const facts = wavedataFacts[trackId];

	if (!settings.hasWaveform) return facts;

	return { ...facts, url: wavedataUrl(trackId) };
}

function wavedataUrl(trackId: string): string {
	const url = new URL(`/wavedata/${trackId}.wavedata`, fixtureOrigin);

	url.searchParams.set('run', settings.run);

	return url.href;
}

function isFixture(row: string): row is keyof typeof fixtures {
	return Object.hasOwn(fixtures, row);
}

function readChoice<Choice extends string>(
	name: string,
	choices: readonly [Choice, ...Array<Choice>],
): Choice {
	const value = parameters.get(name);

	return choices.find((choice) => choice === value) ?? choices[0];
}

function sourcesOf(trackId: string): Array<StreamSource> {
	const source = { type: streamTypes[settings.type], url: streamUrl(trackId) };

	if (!settings.hasFallback) return [source];

	return [{ type: unplayableType, url: refusedUrl(trackId) }, source];
}

function refusedUrl(trackId: string): string {
	const url = new URL(`/garbage/${trackId}.mp4`, fixtureOrigin);

	url.searchParams.set('run', settings.run);

	return url.href;
}

// `stream-<trackId>` breaks one track's stream, so a spec can fail the preload and leave the playing track alone
function streamUrl(trackId: string): string {
	const name = `stream-${trackId}`;
	const behaviour = parameters.has(name) ? readChoice(name, streamBehaviours) : settings.stream;
	const url = new URL(`/${behaviour}/${trackId}.mp4`, fixtureOrigin);

	url.searchParams.set('run', settings.run);

	return url.href;
}

function wait(milliseconds: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, milliseconds);
	});
}

function writePayload(): void {
	const tracks = settings.rows.map((trackId) => ({
		artistLine: 'Fixture Artist',
		artwork: [{ src: `${fixtureOrigin}/audio/art.png`, type: 'image/png', width: 512 }],
		durationMs: fixtures[trackId].durationMs,
		...(settings.isRegions ? { metadata: metadataOf[trackId] } : {}),
		releaseTitle: 'Fixtures',
		sources: sourcesOf(trackId),
		title: fixtures[trackId].title,
		trackId,
	}));
	const payload = document.createElement('div');

	payload.dataset.pzmPayload = JSON.stringify(tracks);
	payload.hidden = true;
	document.body.append(payload);
}

writePayload();

// The store keeps only the latest; a host is sent every one, so a spec reads them all
const diagnostics: Array<PlaybackDiagnostic> = [];
const presses: Array<PlayerPress> = [];
const menuChoices: Array<string> = [];
const menuRequests: Array<MenuRecord> = [];

const skippedReopens = new WeakSet<HTMLElement>();

function openTrackMenu({ anchor, container, origin, signal, trackId }: TrackMenuRequest): void {
	if (skippedReopens.delete(anchor)) return;

	const menu = document.createElement('div');
	const item = document.createElement('button');
	let wasFocusInside = false;

	const skipReopen = (): void => {
		skipNextClick(anchor);
	};
	const close = (): void => {
		if (menu.isConnected) menu.hidePopover();
	};

	menuRequests.push({ origin, trackId });
	menu.popover = 'auto';
	menu.setAttribute('role', 'menu');
	item.type = 'button';
	item.setAttribute('role', 'menuitem');
	item.textContent = `Share ${trackId}`;
	item.addEventListener('click', () => {
		menuChoices.push(trackId);
		close();
	});
	menu.append(item);
	menu.addEventListener('beforetoggle', (event) => {
		if (event.newState === 'closed') wasFocusInside = menu.contains(document.activeElement);
	});
	menu.addEventListener('toggle', (event) => {
		if (event.newState === 'open') return;

		anchor.removeEventListener('pointerdown', skipReopen);
		anchor.setAttribute('expanded', 'false');
		menu.remove();
		if (wasFocusInside && anchor.isConnected) anchor.focus();
	});
	anchor.addEventListener('pointerdown', skipReopen);
	signal.addEventListener('abort', close, { once: true });
	anchor.setAttribute('popup', 'menu');
	anchor.setAttribute('expanded', 'true');
	container.append(menu);
	menu.showPopover();
	item.focus();
}

function skipNextClick(anchor: HTMLElement): void {
	const gesture = new AbortController();

	const settle = (event: Event): void => {
		gesture.abort();
		if (
			event.type === 'pointerup' &&
			event.target instanceof Node &&
			anchor.contains(event.target)
		) {
			return;
		}

		skippedReopens.delete(anchor);
	};

	skippedReopens.add(anchor);
	document.addEventListener('pointerup', settle, { capture: true, signal: gesture.signal });
	document.addEventListener('pointercancel', settle, { capture: true, signal: gesture.signal });
}

function bpmOf(metadata: JsonRecord | undefined): string | undefined {
	const bpm = metadata?.bpm;

	return typeof bpm === 'string' ? bpm : undefined;
}

// The leading number, since the long fixture's cell carries words after it
function tempoOf(metadata: JsonRecord | undefined): number {
	return Number(bpmOf(metadata)?.split(' ', 1)[0] ?? 0);
}

function sortHeader({ clear, shuffle, signal, store }: QueueHeaderParts): Array<Node> {
	const sort = document.createElement('button');

	sort.type = 'button';
	// A pill's label never breaks, so the header has to make room for it
	sort.style.whiteSpace = 'nowrap';
	sort.textContent = 'Sort by tempo, slowest first';
	sort.addEventListener(
		'click',
		() => {
			const sorted = store
				.getState()
				.queue.toSorted((left, right) => tempoOf(left.metadata) - tempoOf(right.metadata));

			store.getState().setQueueOrder(sorted.map((track) => track.queueId));
		},
		{ signal },
	);

	return [shuffle, sort, clear];
}

function themeSwitcher({ signal, view, zoomIn, zoomOut }: PanelControlsParts): Array<Node> {
	const switcher = document.createElement('button');

	switcher.type = 'button';
	switcher.textContent = 'Switch waveform theme';
	switcher.addEventListener(
		'click',
		() => {
			const { setWaveformTheme, waveformTheme } = view.getState();

			setWaveformTheme(waveformTheme === 'ember' ? 'frost' : 'ember');
		},
		{ signal },
	);

	return [switcher, zoomOut, zoomIn];
}

const regionHooks = {
	panelControls: themeSwitcher,
	queueHeader: sortHeader,
	renderCueMetadata: (cue) => bpmOf(cue.metadata),
	renderTrackMetadata: (track) => bpmOf(track.metadata),
} satisfies AstroPlayerHooks;

startAstroPlayer('playground', () => ({
	load: async () => {
		await wait(settings.bindDelay);

		return {
			onEvent: (event) => {
				if (event.kind === 'diagnostic') diagnostics.push(event.diagnostic);
			},
			onPress: (press) => {
				presses.push(press);
			},
			onReady: exposePlayer,
			...(settings.isMenuEnabled ? { onTrackMenu: openTrackMenu } : {}),
			...(settings.isRegions ? regionHooks : {}),
		};
	},
	player: {
		icons: defaultIcons,
		isOverlayPanelScreen: settings.isPanelScreen,
		isProgressStripScreen: settings.isStripScreen,
		labels: defaultLabels,
	},
	seekSeconds,
	stylesheetUrl,
	urls: () => urls,
	...(settings.hasThemes
		? {
				waveformThemes: [
					{ label: 'Ember', name: 'ember' },
					{ label: 'Frost', name: 'frost' },
				],
			}
		: {}),
}));

function holdDialogExits(): void {
	// eslint-disable-next-line @typescript-eslint/unbound-method -- rebound to each element through `apply`
	const animate = Element.prototype.animate;

	Element.prototype.animate = function holdExit(this: Element, ...options) {
		const animation = animate.apply(this, options);

		if (this instanceof HTMLDialogElement) {
			animation.pause();
			heldExits.push(animation);
		}

		return animation;
	};
}

function exposePlayer({ store, view }: AstroPlayer): void {
	Object.defineProperty(window, 'playerPage', {
		value: {
			diagnostics,
			finishExits: () => {
				for (const exit of heldExits.splice(0)) {
					if (exit.playState === 'paused') exit.finish();
				}
			},
			menuChoices,
			menuRequests,
			presses,
			releaseStreams: () => {
				for (const release of heldStreams.splice(0)) release();
			},
			get resolveCount() {
				return streamRequests.length;
			},
			store,
			view,
		} satisfies PlayerPage,
	});
}
