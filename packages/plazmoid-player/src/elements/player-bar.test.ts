import { getByRole } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { defaultLabels } from '#labels.ts';
import { formatTemplate } from '#lib/format.ts';
import { mount } from '#test/mount.ts';

afterEach(() => {
	document.body.replaceChildren();
});

function transportLabels(part: Element): Array<null | string> {
	return [...part.querySelectorAll(':scope .pzm-transport button')].map((button) =>
		button.getAttribute('aria-label'),
	);
}

function expectedTransport(seconds: number): Array<string> {
	return [
		defaultLabels.previous,
		formatTemplate(defaultLabels.seekBack, { seconds }),
		defaultLabels.play,
		formatTemplate(defaultLabels.seekForward, { seconds }),
		defaultLabels.next,
	];
}

describe('<pzm-bar>', () => {
	test('places the seek pair inside the step buttons, under one named region', () => {
		const { part, store } = mount('pzm-bar');

		getByRole(part, 'region', { name: defaultLabels.nowPlaying });
		expect(transportLabels(part)).toEqual(expectedTransport(store.getState().seekSeconds));
		expect(part.querySelector('pzm-artwork')).not.toBeNull();
		expect(part.querySelector('dialog')).not.toBeNull();
		expect(part.querySelector('pzm-scope')).toBeNull();
	});

	test('leaves out what the root turns off', () => {
		const { part, store } = mount('pzm-bar', {
			root: { isArtworkEnabled: false, isOverlayEnabled: false, isPanelEnabled: false },
		});

		expect(transportLabels(part)).toEqual(expectedTransport(store.getState().seekSeconds));
		expect(part.querySelector('pzm-artwork')).toBeNull();
		expect(part.querySelector('pzm-overlay-toggle')).toBeNull();
		expect(part.querySelector('dialog')).toBeNull();
		expect(part.querySelector('pzm-panel, pzm-panel-toggle')).toBeNull();
	});

	test('draws the track menu button before the queue button only when the root has a callback', () => {
		const { part } = mount('pzm-bar');

		expect(part.querySelector('pzm-track-menu-button')).toBeNull();

		document.body.replaceChildren();

		const { part: withMenu } = mount('pzm-bar', { root: { onTrackMenu: vi.fn() } });

		expect(
			withMenu.querySelector(':scope pzm-track-menu-button + pzm-queue-button'),
		).not.toBeNull();
	});

	test('keeps its one bar across a reconnect', async () => {
		const { part, root } = mount('pzm-bar');

		root.remove();
		// Lets the disconnect settle, so the bar is torn down and connects afresh
		await Promise.resolve();
		document.body.append(root);

		expect(part.querySelectorAll('.pzm-bar')).toHaveLength(1);
		expect(transportLabels(part)).toHaveLength(5);
	});
});
