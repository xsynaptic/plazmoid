import type { Page } from '@playwright/test';
import type { PlayerStatus } from '@xsynaptic/plazmoid-core';
import type { PzmWaveform } from '@xsynaptic/plazmoid-ui';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import { fixtureOrigin } from './constants.ts';
import { expect, expectAdvancing, test } from './test.ts';

interface Transition {
	currentIndex: number | undefined;
	isPaused: boolean;
	status: PlayerStatus;
}

declare global {
	interface Window {
		transitions?: Array<Transition>;
		unprimedPlay?: Promise<string>;
	}
}

// Short first, so its 6 s sit inside the preload window from the start and the crossing comes without a wait
const shortThenLong = { rows: 'short,long' };

const onLong = { element: { currentSrc: expect.stringContaining('/long.mp4') } };

const longReady = expect.arrayContaining([
	expect.objectContaining({ currentSrc: expect.stringContaining('/long.mp4'), readyState: 4 }),
]);

// Every store write from here on, so a flicker between two reads still shows
async function recordTransitions(page: Page): Promise<void> {
	await page.evaluate(() => {
		const store = window.playerPage?.store;
		if (!store) throw new Error('The player is not bound');

		const transitions: Array<Transition> = [];

		Object.defineProperty(window, 'transitions', { value: transitions });
		store.subscribe(({ currentIndex, isPaused, status }) => {
			transitions.push({ currentIndex, isPaused, status });
		});
	});
}

// From the first track playing on, which a clean crossing never takes out of playing
async function unsteadyTransitions(page: Page): Promise<Array<Transition>> {
	const transitions = (await page.evaluate(() => window.transitions)) ?? [];
	const start = transitions.findIndex(({ status }) => status === 'playing');

	return transitions
		.slice(start)
		.filter(({ isPaused, status }) => isPaused || status !== 'playing');
}

function crossingStates(diagnostics: Array<{ kind: string; state?: string }>) {
	return diagnostics.filter(({ kind }) => kind === 'crossing').map(({ state }) => state);
}

test('the end of a track crosses onto the preloaded next without loading or pausing', async ({
	harness,
	page,
}) => {
	await harness.open({ query: shortThenLong });
	await recordTransitions(page);
	await page.getByRole('button', { name: 'Play short' }).click();

	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject(onLong);
	await expectAdvancing(harness, 1);

	expect(await page.evaluate(() => window.transitions)).toContainEqual({
		currentIndex: 1,
		isPaused: false,
		status: 'playing',
	});
	expect(await unsteadyTransitions(page)).toEqual([]);
	expect(await harness.read()).toMatchObject({ diagnostics: [], resolveCount: 2 });
});

test('next onto a preloaded deck crosses at once, with no new load or resolve', async ({
	harness,
	page,
}) => {
	await harness.open({ query: shortThenLong });
	await recordTransitions(page);
	await page.getByRole('button', { name: 'Play short' }).click();
	await expect.poll(() => harness.decks()).toEqual(longReady);

	const { loadstarts } = await harness.observed();

	await harness.press('next');

	await expect.poll(() => harness.read()).toMatchObject(onLong);
	await expectAdvancing(harness, 1);
	expect(await unsteadyTransitions(page)).toEqual([]);
	expect(await harness.observed()).toMatchObject({ loadstarts });
	expect(await harness.read()).toMatchObject({ resolveCount: 2, status: 'playing' });
});

test('queue edits inside the window leave the idle deck on the track next would play', async ({
	harness,
	page,
}) => {
	await harness.open({ query: shortThenLong });
	await recordTransitions(page);
	await page.getByRole('button', { name: 'Play short' }).click();
	await expect.poll(() => harness.decks()).toEqual(longReady);

	// Both in one task, so no prepare can start between them
	await page.evaluate(() => {
		const store = window.playerPage?.store;
		const long = store?.getState().queue[1];
		if (!store || !long) throw new Error('Long is not queued');

		store.getState().removeAt(1);
		store.getState().queueTracks([long]);
	});
	const decksAfterEdits = await harness.decks();

	// `currentSrc` outlives the emptied source, so only a deck still holding one counts
	expect(
		decksAfterEdits.filter(
			({ currentSrc, hasSource }) => hasSource && currentSrc.includes('/long.mp4'),
		),
	).toEqual([]);

	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject(onLong);
	await expectAdvancing(harness, 1);
	expect(await unsteadyTransitions(page)).toEqual([]);
	// The fresh queue entry is a new track to the preparation, so it resolves again
	expect(await harness.read()).toMatchObject({ resolveCount: 3, status: 'playing' });
});

test('a preload that errors is reported against its own track, and the end loads it cold', async ({
	consoleGuard,
	harness,
	page,
}) => {
	consoleGuard.allow(/Failed to load resource/, /media resource/i);

	await harness.open({ query: { ...shortThenLong, 'stream-long': 'garbage' } });
	await page.getByRole('button', { name: 'Play short' }).click();

	await expect
		.poll(() => harness.read())
		.toMatchObject({
			diagnostics: expect.arrayContaining([
				expect.objectContaining({ kind: 'media-error', trackId: 'long' }),
			]),
		});
	expect(await harness.read()).toMatchObject({
		currentIndex: 0,
		playbackError: undefined,
		status: 'playing',
	});

	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject({ status: 'error' });
	expect(await harness.read()).toMatchObject({
		currentIndex: 1,
		playbackError: { trackId: 'long' },
		// Short, the one preload, then the cold load and its one re-resolve
		resolveCount: 4,
	});
});

test('a preload that never got a byte gives way to a cold load at the end', async ({
	harness,
	page,
}) => {
	await harness.open({ query: { ...shortThenLong, 'stream-long': 'stalled' } });
	await page.getByRole('button', { name: 'Play short' }).click();

	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject(onLong);
	await expectAdvancing(harness, 1);

	const { diagnostics } = await harness.read();

	expect(crossingStates(diagnostics)).toEqual(['cold']);
	expect(await harness.read()).toMatchObject({ resolveCount: 3, status: 'playing' });
});

test('a preload still resolving at the end is dropped, and its late answer loads nothing', async ({
	harness,
	page,
}) => {
	await harness.open({ query: { ...shortThenLong, held: 1 } });
	await page.getByRole('button', { name: 'Play short' }).click();
	await page.evaluate(() => window.playerPage?.releaseStreams());

	await expect.poll(() => harness.read()).toMatchObject({ resolveCount: 2 });
	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject({ resolveCount: 3 });
	expect(await harness.read()).toMatchObject({ currentIndex: 1, status: 'loading' });

	await page.evaluate(() => window.playerPage?.releaseStreams());

	await expect.poll(() => harness.read()).toMatchObject(onLong);
	await expectAdvancing(harness, 1);
	const { diagnostics } = await harness.read();
	const decks = await harness.decks();

	expect(crossingStates(diagnostics)).toEqual(['cold']);
	expect(decks.filter(({ hasSource }) => hasSource)).toHaveLength(1);
});

test("the panel draws the next track's waveform after the current one before the crossing, and the old one behind after it", async ({
	harness,
	isMobile,
	page,
}) => {
	await harness.open({ query: { ...shortThenLong, waveform: 1 } });
	await page.getByRole('button', { name: 'Play short' }).click();
	if (isMobile) await page.getByRole('button', { exact: true, name: defaultLabels.expand }).click();
	await page.evaluate(() => window.playerPage?.view.getState().setPanelOpen(true));

	await expect
		.poll(() => harness.requests())
		.toContainEqual(expect.objectContaining({ path: '/wavedata/long.wavedata' }));
	expect(await harness.read()).toMatchObject({ currentIndex: 0 });

	const panel = page.locator('pzm-waveform:has(:visible)');
	const adjacent = () =>
		panel.evaluate((waveform: PzmWaveform) => ({
			next: waveform.nextWave?.markers?.[0]?.label,
			previous: Math.round(waveform.previousWave?.durationSeconds ?? 0),
			previousHasPeaks: waveform.previousWave?.peaks !== undefined,
		}));

	await expect.poll(adjacent).toMatchObject({ next: 'Fixture Artist - Long fixture', previous: 0 });

	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject(onLong);
	await expect(page.locator('pzm-waveform:has(:visible) [data-pzm-pending]')).toHaveCount(0);
	await expect
		.poll(adjacent)
		.toStrictEqual({ next: undefined, previous: 6, previousHasPeaks: true });
});

test("a crossing starts without a fresh gesture under each engine's shipped autoplay policy", async ({
	harness,
	page,
}) => {
	// Playwright keeps each engine's shipped policy; `page.evaluate` runs as a gesture, so the page probes it itself
	await page.addInitScript((src) => {
		const outcome = (async () => {
			try {
				await new Audio(src).play();
				return 'played';
			} catch (error) {
				return error instanceof DOMException ? error.name : 'unknown';
			}
		})();

		Object.defineProperty(window, 'unprimedPlay', { value: outcome });
	}, `${fixtureOrigin}/audio/short.mp4`);
	await harness.open({ query: shortThenLong });

	const unprimed = await page.evaluate(() => window.unprimedPlay);

	expect(unprimed, 'the policy lets an untouched page play').toBe('NotAllowedError');

	await page.getByRole('button', { name: 'Play short' }).click();

	await expect.poll(() => harness.read(), { timeout: 15_000 }).toMatchObject(onLong);
	await expectAdvancing(harness, 1);

	const { diagnostics, status } = await harness.read();

	expect(status).toBe('playing');
	expect(diagnostics).toEqual([]);
});
