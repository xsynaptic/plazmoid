import type {
	PlaybackDiagnostic,
	PlayerPress,
	PlayerStoreApi,
	PlayerUrls,
	StreamSource,
	Track,
	TrackDetail,
} from '@xsynaptic/plazmoid-core';
import type { TrackMenuOrigin, TrackMenuRequest, ViewStoreApi } from '@xsynaptic/plazmoid-player';
import type { AstroPlayer } from '@xsynaptic/plazmoid-player/astro';

import { startAstroPlayer } from '@xsynaptic/plazmoid-player/astro';
import stylesheetUrl from '@xsynaptic/plazmoid-player/player.css?url';
import '@xsynaptic/plazmoid-player/icons.css';
import '@xsynaptic/plazmoid-player/theme.css';

import { fixtureOrigin, seekSeconds } from '#e2e/constants.ts';
import { writeFixtureWavedata } from '#e2e/fixture-wavedata.ts';
import { defaultIcons } from '#icons.ts';
import { defaultLabels } from '#labels.ts';

interface MenuRecord {
	origin: TrackMenuOrigin;
	trackId: string;
}

interface PlayerPage {
	diagnostics: Array<PlaybackDiagnostic>;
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

const cued: TrackDetail = {
	cuePoints: [{ artistLine: 'Cue Artist', startSeconds: 20, title: 'Cue Title' }],
};

const fixtures = {
	long: { durationMs: 60_000, title: 'Long fixture' },
	short: { durationMs: 6000, title: 'Short fixture' },
} as const;

const streamTypes = {
	capital: 'audio/mp4; codecs="Opus"',
	lowercase: 'audio/mp4; codecs="opus"',
} as const;

const unplayableType = 'audio/x-unplayable';

const parameters = new URLSearchParams(location.search);

const settings = {
	bindDelay: Number(parameters.get('bindDelay') ?? 0),
	hasFallback: parameters.has('fallback'),
	hasWaveform: parameters.has('waveform'),
	isCued: parameters.has('cued'),
	isMenuEnabled: parameters.has('menu'),
	// Holds stream answers until a spec releases them, so it can press buttons while a track is still loading
	isResolveHeld: parameters.has('held'),
	rows: (parameters.get('rows') ?? 'long,short').split(',').filter((row) => isFixture(row)),
	run: parameters.get('run') ?? 'manual',
	stream: readChoice('stream', ['audio', 'missing', 'garbage', 'hang', 'flaky', 'stalled']),
	type: readChoice('type', ['capital', 'lowercase']),
};

const waveformFacts =
	settings.hasWaveform || settings.isCued ? writeFixtureWavedata().facts : undefined;

let resolveCount = 0;

const heldStreams: Array<() => void> = [];

const urls: PlayerUrls = {
	detail: (track) => Promise.resolve(detailOf(track)),
	// Counted, so a spec can tell a re-resolve from a first load
	stream: async ({ sources = [] }) => {
		resolveCount += 1;

		if (settings.isResolveHeld) {
			await new Promise<void>((release) => {
				heldStreams.push(release);
			});
		}

		return { sources, status: 'ok' };
	},
};

function detailOf({ trackId }: Track): TrackDetail {
	const waveform = waveformOf(trackId);

	return { ...(settings.isCued ? cued : {}), ...(waveform ? { waveform } : {}) };
}

function waveformOf(trackId: string): TrackDetail['waveform'] {
	if (!waveformFacts) return undefined;
	if (!settings.hasWaveform) return waveformFacts;

	return {
		...waveformFacts,
		url: wavedataUrl(trackId),
	};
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

function streamUrl(trackId: string): string {
	const url = new URL(`/${settings.stream}/${trackId}.mp4`, fixtureOrigin);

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

let reopenSkipped: HTMLElement | undefined;

function openTrackMenu({ anchor, container, origin, signal, trackId }: TrackMenuRequest): void {
	if (reopenSkipped === anchor) {
		reopenSkipped = undefined;
		return;
	}

	const menu = document.createElement('div');
	const item = document.createElement('button');
	let hadFocus = false;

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
		if (event.newState === 'closed') hadFocus = menu.contains(document.activeElement);
	});
	menu.addEventListener('toggle', (event) => {
		if (event.newState === 'open') return;

		anchor.removeEventListener('pointerdown', skipReopen);
		anchor.setAttribute('expanded', 'false');
		menu.remove();
		if (hadFocus && anchor.isConnected) anchor.focus();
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

		reopenSkipped = undefined;
	};

	reopenSkipped = anchor;
	document.addEventListener('pointerup', settle, { capture: true, signal: gesture.signal });
	document.addEventListener('pointercancel', settle, { capture: true, signal: gesture.signal });
}

startAstroPlayer(() => ({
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
		};
	},
	player: { icons: defaultIcons, labels: defaultLabels },
	seekSeconds,
	stylesheetUrl,
	urls: () => urls,
}));

function exposePlayer({ store, view }: AstroPlayer): void {
	Object.defineProperty(window, 'playerPage', {
		value: {
			diagnostics,
			menuChoices,
			menuRequests,
			presses,
			releaseStreams: () => {
				for (const release of heldStreams.splice(0)) release();
			},
			get resolveCount() {
				return resolveCount;
			},
			store,
			view,
		} satisfies PlayerPage,
	});
}
