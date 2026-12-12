import { afterEach, assert, describe, expect, test, vi } from 'vitest';

import { mount, sampleTrack } from '#test/mount.ts';

afterEach(() => {
	document.body.replaceChildren();
});

describe('<pzm-track-metadata>', () => {
	test("redraws the bar's cell for each track shown, and stays hidden with nothing to draw", () => {
		const renderTrackMetadata = vi.fn((track: { title: string }) =>
			track.title.endsWith('b') ? '' : `${track.title} meta`,
		);
		const { part, store } = mount('pzm-bar', { root: { renderTrackMetadata } });
		const cell = part.querySelector(':scope .pzm-bar-grid pzm-track-metadata');

		assert(cell instanceof HTMLElement, 'The bar has no metadata cell');

		expect(cell.hidden).toBe(true);

		const [first, second] = [sampleTrack('a'), sampleTrack('b')];

		store.getState().playQueue([first, second], 'a');

		expect(cell.hidden).toBe(false);
		expect(cell.querySelector('.pzm-track-metadata')?.textContent).toBe(`${first.title} meta`);
		expect(renderTrackMetadata).toHaveBeenLastCalledWith(
			expect.objectContaining({ trackId: 'a' }),
			'bar',
		);

		store.getState().playQueue([first, second], 'b');

		expect(cell.hidden).toBe(true);
	});
});
