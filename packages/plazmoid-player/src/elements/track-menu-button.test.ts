import type { Mock } from 'vitest';

import { getByRole } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { TrackMenuRequest } from '#types.ts';

import { defaultLabels } from '#labels.ts';
import { mount, sampleTrack } from '#test/mount.ts';

type OnTrackMenu = Mock<(request: TrackMenuRequest) => void>;

function mountButton(onTrackMenu: OnTrackMenu = vi.fn()) {
	const mounted = mount('pzm-track-menu-button', { root: { onTrackMenu } });
	const anchor = mounted.part.querySelector('sonic-button');
	if (!anchor) throw new Error('The part rendered no button');

	const press = (): void => {
		getByRole(anchor, 'button').click();
	};

	return { ...mounted, anchor, press };
}

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('<pzm-track-menu-button>', () => {
	test('names the displayed track, follows a switch, and is soft-disabled with nothing displayed', () => {
		const { anchor, store } = mountButton();

		expect(anchor.softDisabled).toBe(true);
		expect(anchor.getAttribute('aria-label')).toBe(defaultLabels.trackMenuEmpty);

		store.getState().loadQueue([sampleTrack('a'), sampleTrack('b')]);

		expect(anchor.softDisabled).toBe(false);
		expect(anchor.getAttribute('aria-label')).toBe('More options for Mix a');

		store.getState().playAt(1);

		expect(anchor.getAttribute('aria-label')).toBe('More options for Mix b');

		store.getState().clearQueue();

		expect(anchor.softDisabled).toBe(true);
		expect(anchor.getAttribute('aria-label')).toBe(defaultLabels.trackMenuEmpty);
	});

	test('hands the host the displayed track from the bar, anchored on the button inside the root', () => {
		const onTrackMenu: OnTrackMenu = vi.fn();
		const onPress = vi.fn();
		const { anchor, press, root, store } = mountButton(onTrackMenu);

		root.onPress = onPress;
		store.getState().loadQueue([sampleTrack('a'), sampleTrack('b')]);
		press();

		expect(onTrackMenu).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ anchor, container: root, origin: 'bar', trackId: 'a' }),
		);
		expect(onPress).not.toHaveBeenCalled();
		expect(store.getState().isPaused).toBe(true);
	});

	test('reports a throwing callback and still reaches it on the next press', () => {
		const failure = new Error('host menu failed');
		const reportError = vi.fn();
		const onTrackMenu: OnTrackMenu = vi
			.fn<(request: TrackMenuRequest) => void>()
			.mockImplementationOnce(() => {
				throw failure;
			});

		vi.stubGlobal('reportError', reportError);

		const { press, store } = mountButton(onTrackMenu);

		store.getState().loadQueue([sampleTrack('a')]);
		press();
		press();

		expect(reportError).toHaveBeenCalledWith(failure);
		expect(onTrackMenu).toHaveBeenCalledTimes(2);
	});
});
