import type { PlayerStore, Track } from '@xsynaptic/plazmoid-core';
import type { Mock } from 'vitest';

import {
	fireEvent,
	getAllByRole,
	getByRole,
	getByText,
	queryAllByRole,
} from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { MountOptions } from '#test/mount.ts';
import type { QueueHeaderParts, TrackMenuRequest } from '#types.ts';

import { trayModule } from '#elements/tray/tray-module.ts';
import { defaultLabels } from '#labels.ts';
import { LazyModuleError } from '#lib/lazy-module.ts';
import { mount, sampleTrack } from '#test/mount.ts';

const threeTracks = [sampleTrack('a'), sampleTrack('b'), sampleTrack('c')];

// happy-dom lays nothing out, so each row reports a 40px slot down the list
async function mountDraggableTray() {
	const mounted = await mountTray();
	const list = getByRole(mounted.part, 'list');
	const rowHeight = 40;

	vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 400));

	for (const [index, row] of getAllByRole(list, 'listitem').entries()) {
		vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
			new DOMRect(0, index * rowHeight, 320, rowHeight),
		);
	}

	const [handle] = getAllByRole(list, 'button', { name: defaultLabels.reorder });
	if (!handle) throw new Error('The tray drew no reorder handle');

	return { handle, list, mounted };
}

interface TrayMount {
	root?: MountOptions['root'];
	tracks?: Array<Track>;
}

// The tray alone, outside the popover whose dismiss happy-dom misreads once a press removes its own row
async function mountTray({ root = {}, tracks = threeTracks }: TrayMount = {}) {
	await trayModule.load();

	const onPress = vi.fn();
	const mounted = mount('pzm-tray', { root: { onPress, ...root } });

	mounted.store.getState().loadQueue(tracks);

	return { ...mounted, onPress };
}

async function openQueue(root: MountOptions['root'] = {}) {
	const onPress = vi.fn();
	const mounted = mount('pzm-queue-button', { root: { onPress, ...root } });
	const trigger = getByRole(mounted.part, 'button', { name: defaultLabels.queue });

	mounted.store.getState().loadQueue(threeTracks);
	trigger.click();

	return { ...mounted, onPress, tray: await waitForTray(mounted.part), trigger };
}

function menuButton(container: HTMLElement, title: string) {
	const anchor = getByRole(container, 'button', { name: `More options for ${title}` }).closest(
		'pzm-button',
	);
	if (!anchor) throw new Error(`The row for ${title} has no menu button`);

	return anchor;
}

async function openHostSurface() {
	const surface = document.createElement('div');
	const item = document.createElement('button');
	const onTrackMenu = vi.fn(({ container }: TrackMenuRequest) => {
		container.append(surface);
	});

	surface.popover = 'auto';
	surface.append(item);

	const opened = await openQueue({ onTrackMenu });

	return { ...opened, anchor: menuButton(opened.tray, 'Mix b'), surface };
}

function playback({ currentIndex, isPaused, queue, status }: PlayerStore) {
	return { currentIndex, isPaused, queue, status };
}

function toggleHostPopover(surface: HTMLElement, newState: 'closed' | 'open'): void {
	surface.dispatchEvent(Object.assign(new Event('toggle'), { newState }));
}

function presses(onPress: ReturnType<typeof vi.fn>): Array<unknown> {
	return onPress.mock.calls.map(([press]: Array<unknown>) => press);
}

function queuedIds({ store }: ReturnType<typeof mount>): Array<string> {
	return store.getState().queue.map((track) => track.trackId);
}

function bpmOf({ metadata }: Pick<Track, 'metadata'>): string | undefined {
	const bpm = metadata?.bpm;

	return typeof bpm === 'string' ? bpm : undefined;
}

function picks(part: HTMLElement): Array<HTMLElement> {
	return [...part.querySelectorAll<HTMLElement>('.pzm-tray-pick')];
}

function siteButton(label: string): HTMLButtonElement {
	const button = document.createElement('button');

	button.type = 'button';
	button.textContent = label;

	return button;
}

async function waitForTray(part: HTMLElement): Promise<HTMLElement> {
	return vi.waitFor(() => {
		const tray = part.querySelector('pzm-tray');
		if (!tray?.firstElementChild) throw new Error('The tray has not arrived');

		return tray;
	});
}

afterEach(() => {
	document.body.replaceChildren();
});

describe('<pzm-queue-button> with its tray', () => {
	test('opens on a press and plays the row picked', async () => {
		const { store, tray, trigger, view } = await openQueue();

		expect(trigger.getAttribute('aria-expanded')).toBe('true');

		getByRole(tray, 'button', { name: /Mix b/ }).click();

		expect(store.getState().currentIndex).toBe(1);
		expect(view.getState().isTrayOpen).toBe(true);
	});

	test('reports opening, a pick, a pick on the loaded row as its toggle, Shuffle each way, and Clear', async () => {
		const { onPress, part, tray, trigger } = await openQueue();
		const shuffle = getByRole(part, 'button', { name: defaultLabels.shuffle });

		getByRole(tray, 'button', { name: /Mix b/ }).click();
		getByRole(tray, 'button', { name: /Mix b/ }).click();
		shuffle.click();
		shuffle.click();
		getByRole(part, 'button', { name: defaultLabels.clearQueue }).click();
		trigger.click();

		expect(presses(onPress)).toStrictEqual([
			{ action: 'open', part: 'tray' },
			{ action: 'pick', origin: 'tray', trackId: 'b' },
			{ action: 'pause', origin: 'tray', trackId: 'b' },
			{ action: 'shuffle', isShuffling: true, origin: 'tray' },
			{ action: 'shuffle', isShuffling: false, origin: 'tray' },
			{ action: 'clear', origin: 'tray', trackCount: 3 },
		]);
	});

	test('heads the tray with Shuffle, which reads pressed while on, and Clear', async () => {
		const { part, store } = await openQueue();
		const shuffle = getByRole(part, 'button', { name: defaultLabels.shuffle });

		shuffle.click();

		expect(store.getState().isShuffling).toBe(true);
		expect(shuffle.getAttribute('aria-pressed')).toBe('true');

		getByRole(part, 'button', { name: defaultLabels.clearQueue }).click();

		expect(store.getState().queue).toHaveLength(0);
	});

	test('closes on a click outside it and on Escape, handing focus back to the trigger', async () => {
		const { part, trigger, view } = await openQueue();

		document.body.click();

		expect(view.getState().isTrayOpen).toBe(false);
		expect(part.querySelector('pzm-tray')).toBeNull();

		trigger.click();
		fireEvent.keyDown(getByRole(await waitForTray(part), 'button', { name: /Mix b/ }), {
			key: 'Escape',
		});

		expect(view.getState().isTrayOpen).toBe(false);
		expect(document.activeElement).toBe(trigger);
	});

	test("hands a row's track to the host from its menu button, leaving playback and the queue as they were", async () => {
		type OnTrackMenu = Mock<(request: TrackMenuRequest) => void>;
		const onTrackMenu: OnTrackMenu = vi.fn();
		const { onPress, part, store, tray } = await openQueue({ onTrackMenu });
		const before = playback(store.getState());
		const anchor = menuButton(tray, 'Mix b');

		onPress.mockClear();
		getByRole(anchor, 'button').click();

		expect(onTrackMenu).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				anchor,
				container: part.querySelector('.pzm-queue-popover'),
				origin: 'tray',
				trackId: 'b',
			}),
		);
		expect(playback(store.getState())).toStrictEqual(before);
		expect(onPress).not.toHaveBeenCalled();
	});

	test("leaves the tray open for Escape inside a host's surface or while its popover is open, and closes once it is not", async () => {
		const { anchor, surface, trigger, view } = await openHostSurface();
		const item = getByRole(surface, 'button');

		getByRole(anchor, 'button').click();
		fireEvent.keyDown(item, { key: 'Escape' });

		expect(view.getState().isTrayOpen).toBe(true);

		toggleHostPopover(surface, 'open');
		fireEvent.keyDown(getByRole(anchor, 'button'), { key: 'Escape' });

		expect(view.getState().isTrayOpen).toBe(true);

		toggleHostPopover(surface, 'closed');
		fireEvent.keyDown(getByRole(anchor, 'button'), { key: 'Escape' });

		expect(view.getState().isTrayOpen).toBe(false);
		expect(document.activeElement).toBe(trigger);
	});

	test('lets Escape close the tray again after a host popover leaves while still open', async () => {
		const { anchor, part, surface, trigger, view } = await openHostSurface();

		getByRole(anchor, 'button').click();
		toggleHostPopover(surface, 'open');
		view.getState().setTrayOpen(false);
		trigger.click();
		await waitForTray(part);
		fireEvent.keyDown(trigger, { key: 'Escape' });

		expect(view.getState().isTrayOpen).toBe(false);
	});

	test('stays closed and reports the failure when the tray fails to arrive', async () => {
		const offline = new LazyModuleError('tray', 'offline');
		const reportError = vi.fn();

		vi.spyOn(trayModule, 'load').mockRejectedValueOnce(offline);
		vi.stubGlobal('reportError', reportError);

		const { part, store, view } = mount('pzm-queue-button');
		const trigger = getByRole(part, 'button', { name: defaultLabels.queue });

		store.getState().loadQueue([sampleTrack('a')]);
		trigger.click();

		await vi.waitFor(() => {
			expect(view.getState().isTrayOpen).toBe(false);
		});
		expect(trigger.getAttribute('aria-expanded')).toBe('false');
		expect(reportError).toHaveBeenCalledWith(offline);
	});
});

describe('<pzm-tray>', () => {
	test('draws no menu button on a row when the root has no callback', async () => {
		const { part } = await mountTray();

		expect(queryAllByRole(part, 'button', { name: /More options/ })).toHaveLength(0);
	});

	test("keeps a row's menu button and the host's popup state across a rename and a move", async () => {
		const { part, store } = await mountTray({ root: { onTrackMenu: vi.fn() } });
		const anchor = menuButton(part, 'Mix b');

		anchor.setAttribute('popup', 'menu');
		anchor.setAttribute('expanded', 'true');
		store
			.getState()
			.refreshQueue([sampleTrack('a'), sampleTrack('b', { title: 'Renamed' }), sampleTrack('c')]);
		store.getState().moveTrack(1, 0);

		expect(menuButton(part, 'Renamed')).toBe(anchor);
		expect(getByRole(anchor, 'button').getAttribute('aria-expanded')).toBe('true');
		expect(getByRole(anchor, 'button').getAttribute('aria-haspopup')).toBe('menu');
	});

	test('removes a row, and shows the empty message once the queue is cleared', async () => {
		const { part, store } = await mountTray();

		getAllByRole(part, 'button', { name: defaultLabels.removeFromQueue })[1]?.click();

		expect(getAllByRole(part, 'listitem').map((row) => row.textContent)).toStrictEqual([
			expect.stringContaining('Mix a'),
			expect.stringContaining('Mix c'),
		]);

		store.getState().clearQueue();

		expect(queryAllByRole(part, 'listitem')).toHaveLength(0);
		expect(getByText(part, defaultLabels.empty).hidden).toBe(false);
	});

	test('moves a row on Alt+Arrow, announces the move and keeps focus on its handle', async () => {
		const mounted = await mountTray();
		const handle = getAllByRole(mounted.part, 'button', { name: defaultLabels.reorder })[1];

		handle?.focus();
		fireEvent.keyDown(handle ?? document.body, { altKey: true, key: 'ArrowUp' });

		expect(queuedIds(mounted)).toStrictEqual(['b', 'a', 'c']);
		expect(getByRole(mounted.part, 'status').textContent).toBe('Moved to position 1 of 3');
		expect(document.activeElement).toBe(handle);
		expect(presses(mounted.onPress)).toStrictEqual([
			{ action: 'move', from: 1, origin: 'tray', to: 0, trackId: 'b' },
		]);
	});

	test('reports a removed row by its track', async () => {
		const { onPress, part } = await mountTray();

		getAllByRole(part, 'button', { name: defaultLabels.removeFromQueue })[1]?.click();

		expect(presses(onPress)).toStrictEqual([{ action: 'remove', origin: 'tray', trackId: 'b' }]);
	});

	test('leaves a drag running when another pointer lifts elsewhere in the list', async () => {
		const { handle, list, mounted } = await mountDraggableTray();

		fireEvent.pointerDown(handle, { clientY: 60, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientY: 110, pointerId: 1 });
		fireEvent.pointerUp(list, { pointerId: 2 });
		fireEvent.pointerCancel(list, { pointerId: 2 });

		expect(queuedIds(mounted)).toStrictEqual(['a', 'b', 'c']);
		expect(mounted.onPress).not.toHaveBeenCalled();

		fireEvent.pointerUp(handle, { pointerId: 1 });

		expect(queuedIds(mounted)).toStrictEqual(['b', 'c', 'a']);
		expect(presses(mounted.onPress)).toStrictEqual([
			{ action: 'move', from: 0, origin: 'tray', to: 2, trackId: 'a' },
		]);
	});
});

describe('<pzm-tray> metadata cells', () => {
	const bpmTracks = [
		sampleTrack('a', { metadata: { bpm: '128' } }),
		sampleTrack('b'),
		sampleTrack('c', { metadata: { bpm: '' } }),
	];

	test('draws text inside the pick button, so it joins the row name, and leaves no cell for nothing', async () => {
		const origins = new Set<string>();
		const { part } = await mountTray({
			root: {
				renderTrackMetadata: (track, origin) => {
					origins.add(origin);

					return bpmOf(track);
				},
			},
			tracks: bpmTracks,
		});

		expect([...origins]).toEqual(['tray']);
		const [first, second, third] = picks(part);

		expect(first?.querySelector(':scope > .pzm-row-metadata')?.textContent).toBe('128');
		expect(getByRole(part, 'button', { name: /Mix a.*128/u })).toBe(first);
		expect(second?.querySelector('.pzm-row-metadata')).toBeNull();
		expect(third?.querySelector('.pzm-row-metadata')).toBeNull();
	});

	test('draws a node the host renders', async () => {
		const { part } = await mountTray({
			root: {
				renderTrackMetadata: (track) => {
					const abbreviation = document.createElement('abbr');

					abbreviation.title = 'beats per minute';
					abbreviation.textContent = bpmOf(track) ?? '';

					return abbreviation;
				},
			},
			tracks: bpmTracks,
		});

		expect(picks(part)[0]?.querySelector(':scope > .pzm-row-metadata > abbr')?.textContent).toBe(
			'128',
		);
	});

	test('draws a row again only when its track object changes', async () => {
		const render = vi.fn((track: Track) => bpmOf(track));
		const mounted = await mountTray({ root: { renderTrackMetadata: render }, tracks: bpmTracks });

		expect(render).toHaveBeenCalledTimes(3);

		mounted.store.getState().moveTrack(0, 2);
		mounted.store.getState().playAt(0);

		expect(render).toHaveBeenCalledTimes(3);

		mounted.store.getState().refreshQueue([sampleTrack('a', { metadata: { bpm: '130' } })]);

		expect(render).toHaveBeenCalledTimes(4);
		expect(picks(mounted.part)[2]?.querySelector('.pzm-row-metadata')?.textContent).toBe('130');
	});

	test('a renderer that throws leaves no cell and is reported', async () => {
		const reportError = vi.fn();

		vi.stubGlobal('reportError', reportError);

		const { part } = await mountTray({
			root: {
				renderTrackMetadata: () => {
					throw new Error('render');
				},
			},
		});

		expect(part.querySelector('.pzm-row-metadata')).toBeNull();
		expect(getAllByRole(part, 'button', { name: /Mix a/u })).toHaveLength(1);
		expect(reportError).toHaveBeenCalledTimes(3);
	});

	test('draws no cell without a renderer', async () => {
		const { part } = await mountTray({ tracks: bpmTracks });

		expect(part.querySelector('.pzm-row-metadata')).toBeNull();
	});
});

describe('the queue header', () => {
	type QueueHeader = Mock<(parts: QueueHeaderParts) => ReadonlyArray<Node>>;

	function lastParts(queueHeader: QueueHeader): QueueHeaderParts {
		const [parts] = queueHeader.mock.lastCall ?? [];
		if (!parts) throw new Error('The header was never drawn');

		return parts;
	}

	async function openHeader(queueHeader: QueueHeader) {
		const opened = await openQueue({ queueHeader });

		await vi.waitFor(() => {
			expect(queueHeader).toHaveBeenCalled();
		});

		const actions = opened.part.querySelector<HTMLElement>('.pzm-queue-actions');
		if (!actions) throw new Error('The tray drew no header actions');

		return { ...opened, actions };
	}

	test('owns the whole header row, so the stock title goes, and comes back without a renderer', async () => {
		const queueHeader: QueueHeader = vi.fn(({ clear, shuffle }) => [shuffle, clear]);
		const { part } = await openHeader(queueHeader);

		expect(part.querySelector('.pzm-header-title')).toBeNull();

		document.body.replaceChildren();

		const stock = await openQueue();

		expect(stock.part.querySelector('.pzm-header-title')?.textContent).toBe(defaultLabels.queue);
	});

	test('draws what the renderer returns, in its order, handed the popover and the store', async () => {
		const sort = siteButton('Sort');
		const queueHeader: QueueHeader = vi.fn(({ clear, shuffle }) => [clear, sort, shuffle]);
		const { actions, part, store } = await openHeader(queueHeader);
		const parts = lastParts(queueHeader);

		expect([...actions.children]).toStrictEqual([parts.clear, sort, parts.shuffle]);
		expect(parts.container).toBe(part.querySelector('.pzm-queue-popover'));
		expect(parts.store).toBe(store);
		expect(queueHeader).toHaveBeenCalledOnce();
	});

	test('keeps the stock buttons working where the site puts them', async () => {
		const queueHeader: QueueHeader = vi.fn(({ clear, shuffle }) => {
			const group = document.createElement('div');

			group.append(shuffle, clear);

			return [group];
		});
		const { onPress, part, store } = await openHeader(queueHeader);
		const shuffle = getByRole(part, 'button', { name: defaultLabels.shuffle });

		shuffle.click();

		expect(store.getState().isShuffling).toBe(true);
		expect(shuffle.getAttribute('aria-pressed')).toBe('true');

		getByRole(part, 'button', { name: defaultLabels.clearQueue }).click();

		expect(store.getState().queue).toHaveLength(0);
		expect(presses(onPress).at(-1)).toStrictEqual({
			action: 'clear',
			origin: 'tray',
			trackCount: 3,
		});
	});

	test("keeps a stock button working in the site's own popover, added to the container after the header returns", async () => {
		const menu = document.createElement('div');
		const queueHeader: QueueHeader = vi.fn(({ clear, container }) => {
			queueMicrotask(() => {
				menu.append(clear);
				container.append(menu);
			});

			return [siteButton('Sort')];
		});
		const { actions, part, store } = await openHeader(queueHeader);

		await vi.waitFor(() => {
			expect(part.contains(menu)).toBe(true);
		});
		getByRole(menu, 'button', { name: defaultLabels.clearQueue }).click();

		expect(actions.contains(lastParts(queueHeader).clear)).toBe(false);
		expect(store.getState().queue).toHaveLength(0);
	});

	test("unbinds a stock button the site leaves out once the header's signal ends", async () => {
		const queueHeader: QueueHeader = vi.fn(() => [siteButton('Sort')]);
		const { part, store, view } = await openHeader(queueHeader);
		const { clear, shuffle } = lastParts(queueHeader);

		expect(queryAllByRole(part, 'button', { name: defaultLabels.shuffle })).toHaveLength(0);
		expect(part.contains(clear)).toBe(false);

		view.getState().setTrayOpen(false);
		store.getState().toggleShuffle();
		clear.click();

		expect(shuffle).toHaveProperty('pressed', false);
		expect(store.getState().queue).toHaveLength(3);
	});

	test('ends the signal when the tray closes, and draws a fresh header on the next open', async () => {
		const queueHeader: QueueHeader = vi.fn(({ clear, shuffle }) => [shuffle, clear]);
		const { part, trigger, view } = await openHeader(queueHeader);
		const first = lastParts(queueHeader);

		view.getState().setTrayOpen(false);

		expect(first.signal.aborted).toBe(true);

		trigger.click();
		await waitForTray(part);
		await vi.waitFor(() => {
			expect(queueHeader).toHaveBeenCalledTimes(2);
		});

		expect(lastParts(queueHeader).signal.aborted).toBe(false);
		expect(lastParts(queueHeader).shuffle).not.toBe(first.shuffle);
	});

	test('draws the stock pair and reports a renderer that throws', async () => {
		const reportError = vi.fn();
		const failure = new Error('header');

		vi.stubGlobal('reportError', reportError);

		const queueHeader: QueueHeader = vi.fn(() => {
			throw failure;
		});
		const { actions } = await openHeader(queueHeader);
		const { clear, shuffle } = lastParts(queueHeader);

		expect([...actions.children]).toStrictEqual([shuffle, clear]);
		expect(reportError).toHaveBeenCalledExactlyOnceWith(failure);
	});
});

// Eight 40px rows whose viewport position each test moves
async function mountMovingTray(scroller: 'ancestor' | 'list' | 'none') {
	const mounted = await mountTray({
		tracks: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => sampleTrack(id)),
	});
	const list = getByRole(mounted.part, 'list');
	const scrolling = scroller === 'list' ? list : list.parentElement;
	if (!scrolling) throw new Error('The tray list has no parent');

	const position = { listTop: 0, scrollTop: 0 };

	if (scroller !== 'none') {
		scrolling.style.overflowY = 'auto';
		Object.defineProperties(scrolling, {
			clientHeight: { get: () => 120 },
			scrollHeight: { get: () => 320 },
			scrollTop: {
				get: () => position.scrollTop,
				set: (value: number) => {
					position.scrollTop = value;
				},
			},
		});
		vi.spyOn(scrolling, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 120));
	}

	const listTop = () => position.listTop - (scroller === 'ancestor' ? position.scrollTop : 0);
	const ownScroll = () => (scroller === 'list' ? position.scrollTop : 0);

	vi.spyOn(list, 'getBoundingClientRect').mockImplementation(
		() => new DOMRect(0, listTop(), 320, 320),
	);
	for (const [index, row] of getAllByRole(list, 'listitem').entries()) {
		vi.spyOn(row, 'getBoundingClientRect').mockImplementation(
			() => new DOMRect(0, listTop() + index * 40 - ownScroll(), 320, 40),
		);
	}

	const [handle] = getAllByRole(list, 'button', { name: defaultLabels.reorder });
	if (!handle) throw new Error('The tray drew no reorder handle');

	return { handle, mounted, position, scrolling };
}

function nextFrame(): Promise<void> {
	return new Promise((resolve) => {
		requestAnimationFrame(() => {
			resolve();
		});
	});
}

describe('<pzm-tray> row drag under a moving list', () => {
	test('drops where the pointer rests after the list slides up beneath it, as the overlay does opening', async () => {
		const { handle, mounted, position } = await mountMovingTray('none');

		fireEvent.pointerDown(handle, { clientY: 20, pointerId: 1 });
		position.listTop = -90;
		await nextFrame();
		fireEvent.pointerUp(handle, { pointerId: 1 });

		expect(presses(mounted.onPress)).toMatchObject([{ action: 'move', from: 0, to: 2 }]);
	});

	test('drops by the scroll of an ancestor, as in the overlay', async () => {
		const { handle, mounted, position } = await mountMovingTray('ancestor');

		fireEvent.pointerDown(handle, { clientY: 60, pointerId: 1 });
		await nextFrame();
		position.scrollTop = 80;
		await nextFrame();
		fireEvent.pointerUp(handle, { pointerId: 1 });

		expect(presses(mounted.onPress)).toMatchObject([{ action: 'move', from: 0, to: 2 }]);
	});

	test('drops by a scroll of the list that lands after the last frame', async () => {
		const { handle, mounted, position } = await mountMovingTray('list');

		fireEvent.pointerDown(handle, { clientY: 20, pointerId: 1 });
		position.scrollTop = 90;
		fireEvent.pointerUp(handle, { pointerId: 1 });

		expect(presses(mounted.onPress)).toMatchObject([{ action: 'move', from: 0, to: 2 }]);
	});
});
