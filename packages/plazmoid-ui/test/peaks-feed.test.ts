import { expect, test, vi } from 'vitest';

import type { PeaksSource } from '#lib/peaks-source.ts';

import { createPeaksFeed } from '#lib/peaks-feed.ts';
import { staticPeaks } from '#lib/peaks-source.ts';

function mountFeed(): { feed: ReturnType<typeof createPeaksFeed>; repaint: () => void } {
	const repaint = vi.fn();

	return { feed: createPeaksFeed(repaint), repaint };
}

test('an ask reads what is pending once per window, and repaints only when the list changed', () => {
	const { feed, repaint } = mountFeed();
	const pending = vi.fn((from: number): Array<[number, number]> => [[from < 100 ? 0 : 80, 200]]);

	feed.follow({ ...staticPeaks(), pending });
	expect(repaint).toHaveBeenCalledTimes(1);

	feed.ask([10, 20]);
	feed.ask([10, 20]);
	expect(pending.mock.calls).toEqual([[10, 20]]);
	expect(feed.due(0).spans).toEqual([[0, 200]]);
	expect(repaint).toHaveBeenCalledTimes(2);

	feed.ask([30, 40]);
	expect(repaint).toHaveBeenCalledTimes(2);

	feed.ask([110, 120]);
	expect(feed.due(0).spans).toEqual([[80, 200]]);
	expect(repaint).toHaveBeenCalledTimes(3);
});

test('a settled request reads what is pending before the repaint, so no frame draws a placeholder over peaks', async () => {
	const { promise, resolve: land } = Promise.withResolvers<undefined>();
	const drawn: Array<number> = [];
	let spans: Array<[number, number]> = [[0, 80]];
	const feed = createPeaksFeed(() => {
		drawn.push(feed.due(0).spans.length);
	});

	feed.follow({ pending: () => spans, request: () => promise });
	feed.ask([0, 10]);

	spans = [];
	land(undefined);
	await vi.waitFor(() => {
		expect(drawn).toEqual([0, 1, 0]);
	});
});

test('a span waits out the delay from when it was first listed, through other windows and the same source again', () => {
	const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
	const { feed } = mountFeed();
	const source = staticPeaks({ pending: [[0, 80]] });

	feed.follow(source);
	feed.ask([0, 10]);
	expect(feed.due(400)).toEqual({ isWaiting: true, spans: [] });

	now.mockReturnValue(1300);
	feed.follow(source);
	feed.ask([5, 15]);

	now.mockReturnValue(1400);
	expect(feed.due(400)).toEqual({ isWaiting: false, spans: [[0, 80]] });
});

test('another source starts with nothing pending, and its same span waits out the delay afresh', () => {
	const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
	const { feed } = mountFeed();

	feed.follow(staticPeaks({ pending: [[0, 80]] }));
	feed.ask([0, 10]);

	now.mockReturnValue(2000);
	feed.follow(staticPeaks({ pending: [[0, 80]] }));
	expect(feed.due(0).spans).toEqual([]);

	feed.ask([0, 10]);
	expect(feed.due(400)).toEqual({ isWaiting: true, spans: [] });
});

test('the same source written again is asked again for the window, and no source asks for nothing', () => {
	const { feed } = mountFeed();
	const request = vi.fn<PeaksSource['request']>();
	const source = { ...staticPeaks(), request };

	feed.follow(source);
	feed.ask([0, 10]);
	feed.follow(source);
	feed.ask([0, 10]);
	expect(request).toHaveBeenCalledTimes(2);

	feed.follow(undefined);
	feed.ask([0, 10]);
	expect(request).toHaveBeenCalledTimes(2);
	expect(feed.due(0).spans).toEqual([]);
});
