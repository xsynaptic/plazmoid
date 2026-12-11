import type { Page } from '@playwright/test';
import type { PlaybackDiagnostic } from '@xsynaptic/plazmoid-core';

import { test as base, expect } from '@playwright/test';
import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';
import { randomUUID } from 'node:crypto';

import { fixtureOrigin, pagePath, seekSeconds } from './constants.ts';

export { expect } from '@playwright/test';

type BarControl = 'clearQueue' | 'next' | 'seekForward';

interface ConsoleGuard {
	allow: (...patterns: Array<RegExp>) => void;
}

interface DeckSnapshot {
	currentSrc: string;
	hasSource: boolean;
	paused: boolean;
	readyState: number;
}

interface ElementSnapshot {
	currentSrc: string;
	currentTime: number;
	duration: number;
	hasSource: boolean;
	muted: boolean;
	networkState: number;
	paused: boolean;
	volume: number;
}

interface Harness {
	decks: () => Promise<Array<DeckSnapshot>>;
	mediaEvents: () => Promise<Array<string>>;
	observed: () => Promise<Observed>;
	// `isBound: false` returns at the load event, before a `bindDelay` has let the player bind
	open: (options?: { isBound?: boolean; query?: Record<string, number | string> }) => Promise<void>;
	press: (control: BarControl) => Promise<void>;
	read: () => Promise<PlayerSnapshot>;
	requests: () => Promise<Array<LoggedRequest>>;
	waitForBind: () => Promise<void>;
}

interface LoggedRequest {
	path: string;
	status: number;
}

interface Observed {
	audioCount: number;
	loadstarts: number;
	playCalls: number;
}

interface PlayerSnapshot {
	currentIndex: number | undefined;
	currentTimeSeconds: number;
	diagnostics: Array<PlaybackDiagnostic>;
	element: ElementSnapshot | undefined;
	isPaused: boolean;
	playbackError: undefined | { stage: string; trackId: string };
	resolveCount: number;
	status: string;
}

declare global {
	interface Window {
		playerAudios?: Array<HTMLAudioElement>;
		playerMediaEvents?: Array<string>;
		playerObserved?: Observed;
	}
}

// Wraps the constructor and each element's `play()`, so a spec can count them without the player exposing either
function observeAudio(): void {
	const observed = { audioCount: 0, loadstarts: 0, playCalls: 0 };
	const audios: Array<HTMLAudioElement> = [];
	const mediaEvents: Array<string> = [];
	const mediaEventTypes = ['abort', 'emptied', 'error', 'pause', 'play', 'playing', 'waiting'];
	const audioProxy = new Proxy(window.Audio, {
		construct(target, argumentsList: ConstructorParameters<typeof Audio>) {
			const audio = Reflect.construct(target, argumentsList);
			const nativePlay = audio.play.bind(audio);

			observed.audioCount += 1;
			audios.push(audio);
			audio.addEventListener('loadstart', () => {
				observed.loadstarts += 1;
			});
			for (const type of mediaEventTypes) {
				audio.addEventListener(type, () => {
					mediaEvents.push(type);
				});
			}
			audio.play = () => {
				observed.playCalls += 1;

				return nativePlay();
			};

			return audio;
		},
	});

	Object.defineProperties(window, {
		Audio: { value: audioProxy },
		playerAudios: { value: audios },
		playerMediaEvents: { value: mediaEvents },
		playerObserved: { value: observed },
	});
}

function controlName(control: Exclude<BarControl, 'clearQueue'>): string {
	return defaultLabels[control].replace('{seconds}', () => String(seekSeconds));
}

async function pressInBar(page: Page, control: BarControl): Promise<void> {
	const bar = page.getByRole('region', { name: defaultLabels.nowPlaying });

	if (control !== 'clearQueue') {
		await bar.getByRole('button', { exact: true, name: controlName(control) }).click();
		return;
	}

	await bar.getByRole('button', { exact: true, name: defaultLabels.queue }).click();
	await bar.getByRole('button', { exact: true, name: defaultLabels.clearQueue }).click();
}

async function pressInOverlay(page: Page, control: BarControl): Promise<void> {
	const overlay = page.getByRole('dialog', { name: defaultLabels.nowPlaying });

	await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();

	if (control === 'clearQueue') {
		await overlay.getByRole('button', { exact: true, name: defaultLabels.lists }).click();
		await page
			.getByRole('dialog', { name: defaultLabels.lists })
			.getByRole('button', { exact: true, name: defaultLabels.clearQueue })
			.click();
		await expect(overlay).toBeHidden();
		return;
	}

	await overlay.getByRole('button', { exact: true, name: controlName(control) }).click();
	// A touch device hides the floating Close behind the cover's swipe, so Escape is the way out every project has
	await page.keyboard.press('Escape');
	await expect(overlay).toBeHidden();
}

function readAudioState(page: Page): Promise<unknown> {
	return page.evaluate(() => {
		const state = window.playerPage?.store.getState();
		const element = state?.getMediaElement();
		const probe = document.createElement('audio');

		return {
			canPlayType: Object.fromEntries(
				['audio/mp4', 'audio/mp4; codecs="Opus"', 'audio/mp4; codecs="opus"'].map((type) => [
					type,
					probe.canPlayType(type),
				]),
			),
			element: element && {
				buffered: Array.from({ length: element.buffered.length }, (_, index) => [
					element.buffered.start(index),
					element.buffered.end(index),
				]),
				currentSrc: element.currentSrc,
				currentTime: element.currentTime,
				duration: element.duration,
				error: element.error && { code: element.error.code, message: element.error.message },
				networkState: element.networkState,
				paused: element.paused,
				readyState: element.readyState,
			},
			store: state && {
				isPaused: state.isPaused,
				playbackError: state.playbackError,
				status: state.status,
			},
		};
	});
}

function readPlayer(page: Page): Promise<PlayerSnapshot> {
	return page.evaluate(() => {
		const playerPage = window.playerPage;
		if (!playerPage) throw new Error('The player is not bound');

		const state = playerPage.store.getState();
		const element = state.getMediaElement();

		return {
			currentIndex: state.currentIndex,
			currentTimeSeconds: state.currentTimeSeconds,
			diagnostics: playerPage.diagnostics,
			element: element && {
				currentSrc: element.currentSrc,
				currentTime: element.currentTime,
				duration: element.duration,
				hasSource: element.hasAttribute('src'),
				muted: element.muted,
				networkState: element.networkState,
				paused: element.paused,
				volume: element.volume,
			},
			isPaused: state.isPaused,
			playbackError: state.playbackError,
			resolveCount: playerPage.resolveCount,
			status: state.status,
		};
	});
}

async function waitForBind(page: Page): Promise<void> {
	await page.waitForFunction(() => window.playerPage !== undefined);
}

export const test = base.extend<{ consoleGuard: ConsoleGuard; harness: Harness }>({
	consoleGuard: [
		async ({ page }, use) => {
			const errors: Array<string> = [];
			const allowed: Array<RegExp> = [];

			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text());
			});
			page.on('pageerror', (error) => {
				errors.push(error.message);
			});

			await use({
				allow: (...patterns) => {
					allowed.push(...patterns);
				},
			});

			const unexpected = errors.filter((error) => allowed.every((pattern) => !pattern.test(error)));

			expect(unexpected, 'unexpected console errors').toEqual([]);
		},
		{ auto: true },
	],

	harness: async ({ isMobile, page }, use, testInfo) => {
		const run = randomUUID();

		await page.addInitScript(observeAudio);
		await use({
			decks: () =>
				page.evaluate(() =>
					(window.playerAudios ?? []).map((audio) => ({
						currentSrc: audio.currentSrc,
						hasSource: audio.hasAttribute('src'),
						paused: audio.paused,
						readyState: audio.readyState,
					})),
				),
			mediaEvents: () => page.evaluate(() => [...(window.playerMediaEvents ?? [])]),
			observed: () =>
				page.evaluate(
					() => window.playerObserved ?? { audioCount: 0, loadstarts: 0, playCalls: 0 },
				),
			open: async ({ isBound = true, query = {} } = {}) => {
				const search = new URLSearchParams({ run });

				for (const [name, value] of Object.entries(query)) search.set(name, String(value));

				await page.goto(`${pagePath}?${search.toString()}`);

				if (isBound) await waitForBind(page);
			},
			press: (control) => (isMobile ? pressInOverlay(page, control) : pressInBar(page, control)),
			read: () => readPlayer(page),
			requests: async () => {
				const response = await fetch(`${fixtureOrigin}/log?run=${run}`);

				return (await response.json()) as Array<LoggedRequest>;
			},
			waitForBind: () => waitForBind(page),
		});

		if (testInfo.status === testInfo.expectedStatus) return;

		try {
			await testInfo.attach('audio-state.json', {
				body: JSON.stringify(await readAudioState(page), undefined, '\t'),
				contentType: 'application/json',
			});
		} catch {
			// A crashed or closed page has no state left to read
		}
	},
});

export async function expectMediaEventAfter(
	harness: Harness,
	type: string,
	action: () => Promise<void>,
): Promise<void> {
	const before = await harness.mediaEvents();

	await action();
	await expect
		.poll(async () => {
			const events = await harness.mediaEvents();

			return events.slice(before.length);
		})
		.toContain(type);
}

// The element's own clock, which moves only while audio is really decoding
export async function expectAdvancing(
	harness: Harness,
	pastSeconds: number,
	timeout = 10_000,
): Promise<void> {
	await expect
		.poll(
			async () => {
				const { element } = await harness.read();

				return element?.currentTime ?? 0;
			},
			{ timeout },
		)
		.toBeGreaterThan(pastSeconds);
}
