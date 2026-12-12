import { createMemoryStorage, createPlayerStore } from '@xsynaptic/plazmoid-core';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { MountOptions } from '#test/mount.ts';

import { definePlayerElements } from '#elements/define.ts';
import { playerContext } from '#elements/player-context.ts';
import { PlayerRoot } from '#elements/player-root.ts';
import { defaultIcons } from '#icons.ts';
import { defaultLabels } from '#labels.ts';
import { mount, sampleTrack } from '#test/mount.ts';
import { createViewStore } from '#view/view-store.ts';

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

	test('draws each root from its own icons', () => {
		const dot = { body: '<circle cx="1" cy="1" r="1"/>', viewBox: [0, 0, 2, 2] } as const;
		const stock = mount('pzm-step-button', { attributes: { direction: 'next' } });
		const dotted = mount('pzm-step-button', {
			attributes: { direction: 'next' },
			root: { icons: { ...defaultIcons, next: dot } },
		});
		const again = mount('pzm-step-button', { attributes: { direction: 'next' } });
		const drawn = [stock, dotted, again].map(({ root }) =>
			root.querySelector('svg[data-pzm-icon="next"]')?.getAttribute('viewBox'),
		);

		expect(drawn).toStrictEqual(['0 0 24 24', '0 0 2 2', '0 0 24 24']);
	});

	test('names the waveform theme a host styles against, and drops it for the base tokens', () => {
		const { root, view } = mount('pzm-time');

		expect(root.dataset.waveformTheme).toBeUndefined();

		view.getState().setWaveformTheme('magma');

		expect(root.dataset.waveformTheme).toBe('magma');

		view.getState().setWaveformTheme(undefined);

		expect(root.dataset.waveformTheme).toBeUndefined();
	});

	test('refuses a part under a root that holds no icons', () => {
		definePlayerElements();

		const root = Object.assign(document.createElement('pzm-root'), {
			labels: defaultLabels,
			store: createPlayerStore({ storage: createMemoryStorage() }),
			view: createViewStore({ storage: createMemoryStorage() }),
		});
		const part = document.createElement('pzm-time');

		root.append(part);

		expect(() => playerContext(part)).toThrow(/labels and icons/);
	});

	test('takes a store handed to it before its tag was defined', () => {
		const store = createPlayerStore({ storage: createMemoryStorage() });
		const early = Object.assign(document.createElement('pzm-early-root'), {
			labels: defaultLabels,
			store,
			view: createViewStore({ storage: createMemoryStorage() }),
		});

		document.body.append(early);

		defineEarlyRoot();

		expect(early.dataset.status).toBe('idle');
	});

	test('reshapes its bar when a part is switched after connect, keeping the view state', () => {
		const { part, root, view } = mount('pzm-bar');
		const grid = (): Element | null => part.querySelector(':scope .pzm-bar-grid');

		view.getState().toggleTimeMode();
		root.isScopeEnabled = true;

		expect(grid()?.querySelector(':scope > pzm-scope')).not.toBeNull();
		expect(grid()?.hasAttribute('data-scope')).toBe(true);
		expect(part.querySelectorAll(':scope > .pzm-bar')).toHaveLength(1);
		expect(view.getState().timeMode).toBe('remaining');

		root.isScopeEnabled = false;

		expect(grid()?.querySelector(':scope > pzm-scope')).toBeNull();
		expect(grid()?.hasAttribute('data-scope')).toBe(false);
	});

	test("sets the bar's strip in a screen when switched after connect", () => {
		const { part, root } = mount('pzm-bar');
		const strip = (): Element | null =>
			part.querySelector(':scope .pzm-bar-grid .pzm-progress-strip');

		root.isProgressStripScreen = true;

		expect(strip()?.classList.contains('pzm-screen')).toBe(true);

		root.isProgressStripScreen = false;

		expect(strip()?.classList.contains('pzm-screen')).toBe(false);
	});

	test('keeps its bar when a part is set to the value it holds', () => {
		const { part, root } = mount('pzm-bar');
		const bar = part.querySelector(':scope > .pzm-bar');

		root.isScopeEnabled = undefined;
		root.isOverlayEnabled = undefined;

		expect(part.querySelector(':scope > .pzm-bar')).toBe(bar);
	});

	test('closes an open overlay when the overlay is switched off', () => {
		const { root, view } = mount('pzm-bar');

		view.getState().setOverlayOpen(true);
		root.isOverlayEnabled = false;

		expect(view.getState().isOverlayOpen).toBe(false);
	});

	test('applies a part switched while the root is detached once it is attached again', async () => {
		const { part, root } = mount('pzm-bar');
		const parent = root.parentElement;

		root.remove();
		await Promise.resolve();
		root.isScopeEnabled = true;
		parent?.append(root);

		expect(part.querySelector(':scope .pzm-bar-grid > pzm-scope')).not.toBeNull();
	});

	test('takes a part option set before its tag was defined', () => {
		const early = Object.assign(document.createElement('pzm-early-root'), {
			isScopeEnabled: true,
		});

		defineEarlyRoot();

		expect(early.isScopeEnabled).toBe(true);
		expect(Object.hasOwn(early, 'isScopeEnabled')).toBe(false);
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
	const waveform = document.createElement('pzm-waveform');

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
