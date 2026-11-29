import { createMemoryStorage, createPlayerStore } from '@xsynaptic/plazmoid-core';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { MountOptions } from '#test/mount.ts';

import { PlayerRoot } from '#elements/player-root.ts';
import { defaultLabels } from '#labels.ts';
import { mount, sampleTrack } from '#test/mount.ts';

// A tag of its own, so the upgrade happens here whatever else in the file has already defined `pzm-root`
class EarlyRoot extends PlayerRoot {}

function defineEarlyRoot() {
	if (!customElements.get('pzm-early-root')) {
		customElements.define('pzm-early-root', EarlyRoot);
	}
}

afterEach(() => {
	document.body.replaceChildren();
});

describe('<pzm-root>', () => {
	test('mirrors the state a host styles against', () => {
		const { root, store } = mount('pzm-time');

		expect(root.dataset.status).toBe('idle');
		expect(root.dataset.empty).toBe('');
		expect(root.dataset.paused).toBe('');

		store.getState().playQueue([sampleTrack('a')], 'a');

		expect(root.dataset.status).toBe('loading');
		expect(root.dataset.empty).toBeUndefined();
		expect(root.dataset.paused).toBeUndefined();
		expect(root.dataset.waiting).toBe('');
		expect(root.dataset.muted).toBeUndefined();

		store.getState().toggleMuted();

		expect(root.dataset.muted).toBe('');
	});

	test('marks itself pending while the displayed track waits on its detail', async () => {
		const { root, store } = mount('pzm-time');
		const answer = Promise.withResolvers<undefined>();

		store.getState().configure({
			urls: {
				detail: () => answer.promise,
				stream: () => Promise.resolve({ status: 'capped' }),
			},
		});
		store.getState().loadQueue([sampleTrack('a')]);

		await vi.waitFor(() => {
			expect(root.dataset.pending).toBe('');
		});

		answer.resolve(undefined);

		await vi.waitFor(() => {
			expect(root.dataset.pending).toBeUndefined();
		});
	});

	test('takes a store handed to it before its tag was defined', () => {
		const store = createPlayerStore({ storage: createMemoryStorage() });
		const early = Object.assign(document.createElement('pzm-early-root'), {
			labels: defaultLabels,
			store,
		});

		document.body.append(early);

		defineEarlyRoot();

		expect(early.dataset.status).toBe('idle');
	});
});

function rightClick(target: Element, pointerType: string): MouseEvent {
	const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });

	target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType }));
	target.dispatchEvent(menu);

	return menu;
}

function mountWaveform(root: MountOptions['root'] = {}, tracks = [sampleTrack('a')]) {
	const mounted = mount('pzm-time', { root });
	const waveform = document.createElement('sonic-waveform');

	mounted.root.append(waveform);
	mounted.store.getState().loadQueue(tracks);

	return { ...mounted, waveform };
}

describe('<pzm-root> right-click on a waveform', () => {
	test('plays and pauses from a mouse, reported as a waveform press, without the menu', () => {
		const onPress = vi.fn();
		const { store, waveform } = mountWaveform({ onPress });

		expect(rightClick(waveform, 'mouse').defaultPrevented).toBe(true);
		expect(store.getState().isPaused).toBe(false);
		expect(rightClick(waveform, 'mouse').defaultPrevented).toBe(true);
		expect(store.getState().isPaused).toBe(true);
		expect(onPress.mock.calls.map(([press]: Array<unknown>) => press)).toStrictEqual([
			{ action: 'play', isResume: false, origin: 'waveform', trackId: 'a' },
			{ action: 'pause', origin: 'waveform', trackId: 'a' },
		]);
	});

	test('leaves a touch long press its menu', () => {
		const { store, waveform } = mountWaveform();

		expect(rightClick(waveform, 'touch').defaultPrevented).toBe(false);
		expect(store.getState().isPaused).toBe(true);
	});

	test('keeps the menu off the waveform, with nothing to play, and when switched off', () => {
		const switchedOff = mountWaveform({ isWaveformTransportEnabled: false });

		expect(rightClick(mountWaveform().part, 'mouse').defaultPrevented).toBe(false);
		expect(rightClick(mountWaveform({}, []).waveform, 'mouse').defaultPrevented).toBe(false);
		expect(rightClick(switchedOff.waveform, 'mouse').defaultPrevented).toBe(false);
		expect(switchedOff.store.getState().isPaused).toBe(true);
	});
});
