import { afterEach, describe, expect, test } from 'vitest';

import { mount, sampleTrack } from '#test/mount.ts';

afterEach(() => {
	document.body.replaceChildren();
});

describe('<pzm-seek-button>', () => {
	test('stays disabled until a track is loaded, and again once the queue clears', () => {
		const { part, store } = mount('pzm-seek-button', { attributes: { seconds: '-30' } });
		const isDisabled = () => part.querySelector('pzm-button')?.softDisabled;

		expect(isDisabled()).toBe(true);

		store.getState().playQueue([sampleTrack('a')], 'a');

		expect(isDisabled()).toBe(false);

		store.getState().clearQueue();

		expect(isDisabled()).toBe(true);
	});

	test('carries its seconds over the icon, for either direction', () => {
		const back = mount('pzm-seek-button', { attributes: { seconds: '-15' } });
		const forward = mount('pzm-seek-button', { attributes: { seconds: '45' } });
		const counts = [back, forward].map(
			({ part }) => part.querySelector('[data-pzm-button-overlay]')?.textContent,
		);

		expect(counts).toStrictEqual(['15', '45']);
	});
});
