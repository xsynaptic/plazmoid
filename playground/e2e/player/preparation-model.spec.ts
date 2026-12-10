import type { Page } from '@playwright/test';

import { readFileSync } from 'node:fs';

import { fixtureSeconds } from './constants.ts';
import { expect, test } from './test.ts';

interface Observed {
	isIdleHolding: boolean;
	prepared: number;
}

interface PathStep {
	seen: Observed;
	step: string;
}

const witnessPath = new URL('../../../verify/models/preparation/witness.tla', import.meta.url);

const pathStepPattern =
	/\[step \|-> "(\w+)", seen \|-> \[prepared \|-> (\d+), isIdleHolding \|-> (TRUE|FALSE)\]\]/g;

// Inside the window, with time for the path to finish before the track ends
const nearEndSeconds = fixtureSeconds.long - 15;

function readPath(): Array<PathStep> {
	return Array.from(
		readFileSync(witnessPath, 'utf8').matchAll(pathStepPattern),
		([, step = '', prepared = '0', isIdleHolding]) => ({
			seen: { isIdleHolding: isIdleHolding === 'TRUE', prepared: Number(prepared) },
			step,
		}),
	);
}

function readQueueIds(page: Page): Promise<Array<string>> {
	return page.evaluate(
		() => window.playerPage?.store.getState().queue.map(({ queueId }) => queueId) ?? [],
	);
}

// The model names tracks by where they stood when the press queued them, which a move changes
function readObserved(page: Page, queueIds: Array<string>): Promise<Observed> {
	return page.evaluate((ids) => {
		const state = window.playerPage?.store.getState();
		if (!state) throw new Error('The player is not bound');

		const active = state.getMediaElement();
		const idle = (window.playerAudios ?? []).find((audio) => audio !== active);
		const { preparedQueueId } = state;

		return {
			isIdleHolding: idle?.hasAttribute('src') ?? false,
			prepared: preparedQueueId === undefined ? 0 : ids.indexOf(preparedQueueId) + 1,
		};
	}, queueIds);
}

test('the witness path of the preparation model replays in the browser', async ({
	harness,
	page,
}) => {
	const path = readPath();
	let queueIds: Array<string> = [];

	const steps: Array<[name: string, perform: () => Promise<void>]> = [
		[
			'TheStoreMoves',
			async () => {
				await page.getByRole('button', { name: 'Play long' }).click();
				await expect.poll(() => readQueueIds(page)).toHaveLength(3);
				queueIds = await readQueueIds(page);
				await expect.poll(() => harness.read()).toMatchObject({ resolveCount: 1 });
				await page.evaluate(() => window.playerPage?.releaseStreams());
				await expect.poll(() => harness.read()).toMatchObject({ status: 'playing' });
				await page.evaluate((seconds) => {
					window.playerPage?.store.getState().seek(seconds);
				}, nearEndSeconds);
			},
		],
		['ThePrepareAnswers', () => page.evaluate(() => window.playerPage?.releaseStreams())],
		[
			'TheStoreMoves',
			() =>
				page.evaluate(() => {
					window.playerPage?.store.getState().moveTrack(2, 1);
				}),
		],
	];

	expect(steps.map(([name]) => name)).toStrictEqual(path.map(({ step }) => step));

	await harness.open({ query: { held: 1, rows: 'long,short,short' } });

	for (const [index, [, perform]] of steps.entries()) {
		await perform();
		await expect.poll(() => readObserved(page, queueIds)).toStrictEqual(path[index]?.seen);
	}
});
