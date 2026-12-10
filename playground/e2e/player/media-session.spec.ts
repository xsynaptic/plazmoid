import { expect, expectAdvancing, test } from './test.ts';

test.beforeEach(async ({ harness, page }) => {
	await harness.open();
	test.skip(
		!(await page.evaluate(() => 'mediaSession' in navigator)),
		'This engine has no Media Session',
	);
});

// The unit suite's MediaMetadata is a stand-in that records its init; this is the check against the platform's own
test('the platform holds the metadata once playback starts', async ({ harness, page }) => {
	await page.getByRole('button', { name: 'Play long' }).click();
	await expectAdvancing(harness, 1);

	const metadata = await page.evaluate(() => {
		const current = navigator.mediaSession.metadata;

		return (
			current instanceof MediaMetadata && {
				artworkCount: current.artwork.length,
				title: current.title,
			}
		);
	});

	expect(metadata).toEqual({ artworkCount: 1, title: 'Long fixture' });
});
