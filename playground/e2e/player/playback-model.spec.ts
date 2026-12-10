import type { Page } from '@playwright/test';

import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';
import { readFileSync } from 'node:fs';

import { expect, test } from './test.ts';

interface PathStep {
	seen: { isPaused: boolean; status: string };
	step: string;
}

const witnessPath = new URL(
	'../../../packages/plazmoid-player/verify/models/playback/witness.tla',
	import.meta.url,
);

const pathStepPattern =
	/\[step \|-> "(\w+)", seen \|-> \[status \|-> "(\w+)", isPaused \|-> (TRUE|FALSE)\]\]/g;

function readPath(): Array<PathStep> {
	return Array.from(
		readFileSync(witnessPath, 'utf8').matchAll(pathStepPattern),
		([, step = '', status = '', isPaused]) => ({
			seen: { isPaused: isPaused === 'TRUE', status },
			step,
		}),
	);
}

function releaseStreams(page: Page): Promise<void> {
	return page.evaluate(() => {
		window.playerPage?.releaseStreams();
	});
}

test('the witness path of the playback model replays in the browser', async ({ harness, page }) => {
	const path = readPath();
	const steps: Array<[name: string, perform: () => Promise<void>]> = [
		['YouPressPlay', () => page.getByRole('button', { name: 'Play long' }).click()],
		[
			'YouPressPause',
			() => page.getByRole('button', { exact: true, name: defaultLabels.pause }).click(),
		],
		[
			'YouPressPlay',
			() => page.getByRole('button', { exact: true, name: defaultLabels.play }).click(),
		],
		['TheStreamAnswers', () => releaseStreams(page)],
	];

	expect(steps.map(([name]) => name)).toStrictEqual(path.map(({ step }) => step));

	await harness.open({ query: { held: 1 } });

	for (const [index, [, perform]] of steps.entries()) {
		await perform();
		await expect
			.poll(async () => {
				const { isPaused, status } = await harness.read();

				return { isPaused, status };
			})
			.toStrictEqual(path[index]?.seen);
	}
});

// The bug the model found: the stream answers between the element's `waiting` and `pause`, and loading throws the `pause` away
test('a pause whose event a resolve drops still leaves the bar paused', async ({
	harness,
	page,
}) => {
	await harness.open({ query: { held: 1 } });
	await page.getByRole('button', { name: 'Play long' }).click();
	await expect.poll(() => harness.read()).toMatchObject({ isPaused: false, status: 'loading' });

	await page.evaluate(() => {
		const playerPage = window.playerPage;
		const state = playerPage?.store.getState();

		state?.getMediaElement()?.addEventListener(
			'waiting',
			() => {
				playerPage?.releaseStreams();
			},
			{ once: true },
		);
		state?.pause();
		state?.play();
		state?.pause();
	});

	await expect
		.poll(() => harness.read())
		.toMatchObject({
			element: { hasSource: true, paused: true },
			isPaused: true,
			status: 'paused',
		});
});
