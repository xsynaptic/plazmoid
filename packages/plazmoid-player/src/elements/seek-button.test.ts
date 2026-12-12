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

	test('names its seconds in its label, for either direction, and draws no count over the icon', () => {
		const back = mount('pzm-seek-button', { attributes: { seconds: '-15' } });
		const forward = mount('pzm-seek-button', { attributes: { seconds: '45' } });
		const buttons = [back, forward].map(({ part }) => part.querySelector('button'));

		expect(buttons.map((button) => button?.getAttribute('aria-label'))).toStrictEqual([
			'Back 15 seconds',
			'Forward 45 seconds',
		]);
		expect(back.part.querySelector('[data-pzm-stacked]')).toBeNull();
	});
});
