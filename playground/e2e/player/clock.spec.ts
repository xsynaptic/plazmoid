import { expect, test } from './test.ts';

test.skip(({ isMobile }) => isMobile, 'The mini layout keeps its clock off the artist row');

test("a long title, artist and metadata cell stay in the bar's track box, with the clock last on its line", async ({
	harness,
	page,
}) => {
	await page.setViewportSize({ height: 800, width: 720 });
	await harness.open({ query: { regions: 1 } });
	await page.getByRole('button', { name: 'Play short' }).click();

	const edges = await page.locator('pzm-bar .pzm-track').evaluate((track) => {
		const title = track.querySelector(':scope pzm-title pzm-ticker');
		const artist = track.querySelector(':scope pzm-artist-line pzm-ticker');
		const metadata = track.querySelector('.pzm-track-metadata');
		const clock = track.querySelector('.pzm-time');
		if (!title || !artist || !metadata || !clock) {
			throw new Error('The track has no title, artist, metadata or clock');
		}

		Object.assign(title, {
			text: 'A title long enough to run past the width of the track box'.repeat(3),
		});
		Object.assign(artist, {
			text: 'An artist line long enough to run past the width of the track box',
		});
		clock.textContent = '−1:02:33';

		return {
			artist: artist.getBoundingClientRect().right,
			clock: clock.getBoundingClientRect(),
			metadata: metadata.getBoundingClientRect().right,
			title: title.getBoundingClientRect().right,
			track: track.getBoundingClientRect().right,
		};
	});

	expect(edges.clock.width).toBeGreaterThan(0);
	expect(edges.clock.right).toBeLessThanOrEqual(edges.track);
	expect(edges.title).toBeLessThanOrEqual(edges.track);
	expect(edges.artist).toBeLessThanOrEqual(edges.clock.left);
	expect(edges.metadata).toBeLessThanOrEqual(edges.clock.left);
});
