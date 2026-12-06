import type { Mock } from 'vitest';

import {
	fireEvent,
	getAllByRole,
	getByRole,
	queryAllByRole,
	queryByRole,
} from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { TrackMenuRequest } from '#types.ts';

import { overlayBodyModule } from '#elements/overlay/overlay-module.ts';
import { defaultLabels } from '#labels.ts';
import { LazyModuleError } from '#lib/lazy-module.ts';
import { landDetail, mount, sampleTrack } from '#test/mount.ts';

const cuePoints = [
	{ artistLine: 'Nebula Drift', startSeconds: 0, title: 'Opening' },
	{ artistLine: '', startSeconds: 60, title: 'Middle' },
];

function mountOverlay(onPress = vi.fn(), onTrackMenu?: (request: TrackMenuRequest) => void) {
	const mounted = mount('pzm-overlay', {
		root: { onPress, ...(onTrackMenu ? { onTrackMenu } : {}) },
	});
	const toggle = document.createElement('pzm-overlay-toggle');
	const dialog = mounted.part.querySelector('dialog');
	if (!dialog) throw new Error('The overlay rendered no dialog');

	mounted.root.prepend(toggle);

	return {
		...mounted,
		dialog,
		toggle: getByRole(toggle, 'button', { name: defaultLabels.expand }),
	};
}

async function openOverlay({ dialog, toggle }: ReturnType<typeof mountOverlay>) {
	toggle.click();

	return vi.waitFor(() => {
		const close = dialog.querySelector<HTMLButtonElement>('.pzm-overlay-close');
		if (!close) throw new Error('The overlay body has not arrived');

		return close;
	});
}

type OnTrackMenu = Mock<(request: TrackMenuRequest) => void>;

function lastRequest(onTrackMenu: OnTrackMenu): TrackMenuRequest {
	const [request] = onTrackMenu.mock.lastCall ?? [];
	if (!request) throw new Error('The host heard no request');

	return request;
}

function headMenu(dialog: HTMLElement): HTMLElement {
	const head = dialog.querySelector<HTMLElement>('.pzm-overlay-head');
	if (!head) throw new Error('The overlay drew no head');

	return getByRole(head, 'button', { name: /More options/ });
}

function stubLayout() {
	const bodyObservers = new Set<() => void>();
	const size = vi
		.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
		.mockReturnValue(new DOMRect(0, 0, 1280, 800));

	vi.stubGlobal(
		'ResizeObserver',
		class {
			readonly #callback: () => void;

			constructor(callback: () => void) {
				this.#callback = callback;
			}

			disconnect(): void {
				bodyObservers.delete(this.#callback);
			}

			observe(target: Element): void {
				if (target.matches('.pzm-overlay-body')) bodyObservers.add(this.#callback);
			}
		},
	);

	return {
		resize: (width: number, height: number) => {
			size.mockReturnValue(new DOMRect(0, 0, width, height));
			for (const observer of bodyObservers) observer();
		},
	};
}

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('<pzm-overlay>', () => {
	test('opens on expand, and closes from close and from the dialog dropping open', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().loadQueue([sampleTrack('a'), sampleTrack('b')]);

		const close = await openOverlay(mounted);

		expect(mounted.dialog.open).toBe(true);

		close.click();

		expect(mounted.view.getState().isOverlayOpen).toBe(false);
		await vi.waitFor(() => {
			expect(mounted.dialog.open).toBe(false);
		});
		expect(mounted.dialog.childElementCount).toBe(0);

		mounted.toggle.click();
		mounted.dialog.removeAttribute('open');
		await Promise.resolve();

		expect(mounted.view.getState().isOverlayOpen).toBe(false);
		expect(mounted.dialog.childElementCount).toBe(0);
	});

	test('reports opening, its own controls from the overlay, and nothing on close', async () => {
		const onPress = vi.fn();
		const mounted = mountOverlay(onPress);

		mounted.store.getState().playQueue([sampleTrack('a'), sampleTrack('b')], 'a');

		const close = await openOverlay(mounted);

		getByRole(mounted.dialog, 'button', { name: defaultLabels.pause }).click();
		getByRole(mounted.dialog, 'button', { name: defaultLabels.next }).click();
		close.click();

		expect(onPress.mock.calls.map(([press]: Array<unknown>) => press)).toStrictEqual([
			{ action: 'open', part: 'overlay' },
			{ action: 'pause', origin: 'overlay', trackId: 'a' },
			{ action: 'next', origin: 'overlay', trackId: 'b' },
		]);
	});

	test('closes once the queue empties', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().loadQueue([sampleTrack('a')]);
		await openOverlay(mounted);
		getByRole(mounted.dialog, 'button', { name: defaultLabels.clearQueue }).click();

		await vi.waitFor(() => {
			expect(mounted.dialog.open).toBe(false);
			expect(mounted.view.getState().isOverlayOpen).toBe(false);
		});
	});

	test('slides out on Escape through the store, and a reopen mid-exit stays open', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().loadQueue([sampleTrack('a')]);
		await openOverlay(mounted);
		mounted.dialog.dispatchEvent(new Event('cancel', { cancelable: true }));

		expect(mounted.view.getState().isOverlayOpen).toBe(false);
		expect(mounted.dialog.open).toBe(true);

		mounted.toggle.click();
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(mounted.dialog.open).toBe(true);
		expect(mounted.dialog.childElementCount).toBe(1);
	});

	test('closes and reports the failure when its body fails to arrive', async () => {
		const offline = new LazyModuleError('overlay', 'offline');
		const reportError = vi.fn();

		vi.spyOn(overlayBodyModule, 'load').mockRejectedValueOnce(offline);
		vi.stubGlobal('reportError', reportError);

		const mounted = mountOverlay();

		mounted.store.getState().loadQueue([sampleTrack('a')]);
		mounted.toggle.click();

		await vi.waitFor(() => {
			expect(mounted.view.getState().isOverlayOpen).toBe(false);
		});
		expect(mounted.dialog.open).toBe(false);
		expect(reportError).toHaveBeenCalledWith(offline);
	});

	test('draws one waveform panel while it is open', async () => {
		const mounted = mountOverlay();

		mounted.root.append(document.createElement('pzm-panel'));
		mounted.store.getState().playQueue([sampleTrack('a')], 'a');
		mounted.view.getState().setPanelOpen(true);
		await openOverlay(mounted);

		await vi.waitFor(() => {
			const groups = getAllByRole(mounted.root, 'group', { name: defaultLabels.waveformPanel });

			expect(groups).toHaveLength(1);
			expect(groups[0]?.closest('dialog')).toBe(mounted.dialog);
		});
	});

	test('closes for a plain link click and stays open for a modified one', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().loadQueue([sampleTrack('a', { releaseHref: '/releases/winter' })]);
		await openOverlay(mounted);

		const link = getByRole(mounted.dialog, 'link');

		link.addEventListener('click', (event) => {
			event.preventDefault();
		});
		for (const modifier of [
			{ altKey: true },
			{ ctrlKey: true },
			{ metaKey: true },
			{ shiftKey: true },
			{ button: 1 },
		]) {
			fireEvent.click(link, modifier);

			expect(mounted.view.getState().isOverlayOpen).toBe(true);
		}

		fireEvent.click(link);

		expect(mounted.view.getState().isOverlayOpen).toBe(false);
	});

	test('seeks from a cue in the Tracklist and marks the current one', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().playQueue([sampleTrack('a', { durationMs: 180_000 })], 'a');
		landDetail(mounted.store, 'a', { cuePoints });
		await openOverlay(mounted);

		expect(
			getByRole(mounted.dialog, 'tab', { name: defaultLabels.tracklist }).getAttribute(
				'aria-selected',
			),
		).toBe('true');

		const middle = getByRole(mounted.dialog, 'button', { name: /Middle/ });

		middle.click();

		expect(mounted.fake.engine.seek).toHaveBeenCalledWith(60);
		expect(middle.getAttribute('aria-current')).toBe('true');
		expect(
			getByRole(mounted.dialog, 'button', { name: /Opening/ }).getAttribute('aria-current'),
		).toBe('false');
	});

	test('holds the Tracklist tab disabled for a track without cue points', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().playQueue([sampleTrack('a'), sampleTrack('b')], 'a');
		await openOverlay(mounted);

		const queue = getByRole(mounted.dialog, 'tab', { name: defaultLabels.queue });

		expect(getAllByRole(mounted.dialog, 'tab').map((tab) => tab.textContent)).toStrictEqual([
			defaultLabels.tracklist,
			defaultLabels.queue,
		]);
		expect(getByRole(mounted.dialog, 'tab', { name: defaultLabels.tracklist })).toHaveProperty(
			'disabled',
			true,
		);
		expect(queue.getAttribute('aria-selected')).toBe('true');
		expect(getAllByRole(mounted.dialog, 'listitem')).toHaveLength(2);

		queue.focus();
		fireEvent.keyDown(queue, { key: 'ArrowLeft' });

		expect(document.activeElement).toBe(queue);
	});
});

describe('the overlay tabs', () => {
	test('move with the arrow keys, Home and End', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().playQueue([sampleTrack('a')], 'a');
		landDetail(mounted.store, 'a', { cuePoints });
		await openOverlay(mounted);

		const tracklist = getByRole(mounted.dialog, 'tab', { name: defaultLabels.tracklist });
		const queue = getByRole(mounted.dialog, 'tab', { name: defaultLabels.queue });

		tracklist.focus();
		fireEvent.keyDown(tracklist, { key: 'ArrowRight' });

		expect(document.activeElement).toBe(queue);
		expect(queue.getAttribute('aria-selected')).toBe('true');
		expect(tracklist.tabIndex).toBe(-1);

		fireEvent.keyDown(queue, { key: 'ArrowRight' });

		expect(document.activeElement).toBe(tracklist);

		fireEvent.keyDown(tracklist, { key: 'End' });

		expect(document.activeElement).toBe(queue);

		fireEvent.keyDown(queue, { key: 'Home' });

		expect(document.activeElement).toBe(tracklist);
	});

	test('carry Shuffle and Clear in their row only while the Queue shows', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().playQueue([sampleTrack('a')], 'a');
		landDetail(mounted.store, 'a', { cuePoints });
		await openOverlay(mounted);

		expect(queryByRole(mounted.dialog, 'button', { name: defaultLabels.shuffle })).toBeNull();

		getByRole(mounted.dialog, 'tab', { name: defaultLabels.queue }).click();

		expect(getByRole(mounted.dialog, 'button', { name: defaultLabels.shuffle })).toBeDefined();
	});

	test('keep focus when the Tracklist goes with a focused cue', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().playQueue([sampleTrack('a'), sampleTrack('b')], 'a');
		landDetail(mounted.store, 'a', { cuePoints });
		await openOverlay(mounted);
		getByRole(mounted.dialog, 'button', { name: /Middle/ }).focus();
		mounted.store.getState().next();

		expect(document.activeElement).toBe(
			getByRole(mounted.dialog, 'tab', { name: defaultLabels.queue }),
		);
	});
});

describe('the overlay track menu', () => {
	test('is left out of the head and the rows when the root has no callback', async () => {
		const mounted = mountOverlay();

		mounted.store.getState().loadQueue([sampleTrack('a')]);
		await openOverlay(mounted);

		expect(queryAllByRole(mounted.dialog, 'button', { name: /More options/ })).toHaveLength(0);
	});

	test('names the displayed track in the head, after Close and before a linked title, from the overlay', async () => {
		const onTrackMenu: OnTrackMenu = vi.fn();
		const mounted = mountOverlay(vi.fn(), onTrackMenu);

		mounted.store.getState().loadQueue([sampleTrack('a', { releaseHref: '/releases/a' })]);
		await openOverlay(mounted);

		const menu = headMenu(mounted.dialog);
		const focusOrder = [
			...mounted.dialog.querySelectorAll(':scope .pzm-overlay-head :is(button, a[href])'),
		].map((element) => element.getAttribute('aria-label') ?? element.localName);

		expect(focusOrder).toStrictEqual([
			defaultLabels.close,
			'More options for Mix a',
			'a',
			defaultLabels.toggleTimeMode,
		]);

		menu.click();

		expect(onTrackMenu).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				anchor: menu.closest('sonic-button'),
				container: mounted.dialog,
				origin: 'overlay',
				trackId: 'a',
			}),
		);
	});

	test('ends a request as the overlay starts to close', async () => {
		const onTrackMenu: OnTrackMenu = vi.fn();
		const mounted = mountOverlay(vi.fn(), onTrackMenu);

		mounted.store.getState().loadQueue([sampleTrack('a')]);

		const close = await openOverlay(mounted);

		headMenu(mounted.dialog).click();
		close.click();

		expect(lastRequest(onTrackMenu).signal.aborted).toBe(true);
	});

	test("ends a row's request once a switch to the tracklist takes the queue away", async () => {
		const onTrackMenu: OnTrackMenu = vi.fn();
		const mounted = mountOverlay(vi.fn(), onTrackMenu);

		mounted.store.getState().playQueue([sampleTrack('a'), sampleTrack('b')], 'a');
		landDetail(mounted.store, 'a', { cuePoints });
		await openOverlay(mounted);
		getByRole(mounted.dialog, 'tab', { name: defaultLabels.queue }).click();
		getByRole(mounted.dialog, 'button', { name: 'More options for Mix b' }).click();
		getByRole(mounted.dialog, 'tab', { name: defaultLabels.tracklist }).click();
		await Promise.resolve();

		expect(lastRequest(onTrackMenu).signal.aborted).toBe(true);
	});

	test("ends a row's request as the layout switch moves the tabs, and as the phone sheet closes or is cancelled", async () => {
		const layout = stubLayout();
		const onTrackMenu: OnTrackMenu = vi.fn();
		const mounted = mountOverlay(vi.fn(), onTrackMenu);

		mounted.store.getState().loadQueue([sampleTrack('a'), sampleTrack('b')]);
		await openOverlay(mounted);

		const rowMenu = () =>
			getByRole(mounted.dialog, 'button', { hidden: true, name: 'More options for Mix b' });

		rowMenu().click();

		const columns = lastRequest(onTrackMenu);

		layout.resize(390, 844);

		expect(columns.signal.aborted).toBe(true);

		getByRole(mounted.dialog, 'button', { name: defaultLabels.lists }).click();
		rowMenu().click();

		const sheet = lastRequest(onTrackMenu);

		expect(sheet.container).toBe(
			getByRole(mounted.dialog, 'dialog', { hidden: true, name: defaultLabels.lists }),
		);
		expect(sheet.signal.aborted).toBe(false);

		getAllByRole(sheet.container, 'button', { name: defaultLabels.close })[0]?.click();

		expect(sheet.signal.aborted).toBe(true);

		await vi.waitFor(() => {
			expect(sheet.container).toHaveProperty('open', false);
		});
		getByRole(mounted.dialog, 'button', { name: defaultLabels.lists }).click();
		rowMenu().click();
		sheet.container.dispatchEvent(new Event('cancel', { cancelable: true }));

		expect(lastRequest(onTrackMenu).signal.aborted).toBe(true);
	});
});

describe('the overlay sheet', () => {
	test('raises the tabs over the phone layout, focused on the sheet, and closes', async () => {
		vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
			new DOMRect(0, 0, 390, 844),
		);

		const mounted = mountOverlay();

		mounted.store.getState().playQueue([sampleTrack('a')], 'a');
		landDetail(mounted.store, 'a', { cuePoints });
		await openOverlay(mounted);

		const opener = getByRole(mounted.dialog, 'button', { name: defaultLabels.lists });

		opener.click();

		const sheet = getByRole(mounted.dialog, 'dialog', { hidden: true, name: defaultLabels.lists });

		expect(sheet).toHaveProperty('open', true);
		expect(document.activeElement).toBe(sheet);
		expect(
			getByRole(sheet, 'tab', { name: defaultLabels.tracklist }).getAttribute('aria-selected'),
		).toBe('true');
		expect(getByRole(sheet, 'button', { name: /Middle/ }).textContent).toContain('Middle');

		getByRole(sheet, 'button', { name: defaultLabels.close }).click();

		await vi.waitFor(() => {
			expect(sheet).toHaveProperty('open', false);
		});
		expect(mounted.view.getState().isOverlayOpen).toBe(true);
	});

	test('dismisses on a drag down the header row and reopens in place', async () => {
		vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
			new DOMRect(0, 0, 390, 844),
		);

		const mounted = mountOverlay();

		mounted.store.getState().playQueue([sampleTrack('a')], 'a');
		landDetail(mounted.store, 'a', { cuePoints });
		await openOverlay(mounted);

		const opener = getByRole(mounted.dialog, 'button', { name: defaultLabels.lists });

		opener.click();

		const sheet = getByRole(mounted.dialog, 'dialog', { hidden: true, name: defaultLabels.lists });
		const tablist = getByRole(sheet, 'tablist');

		fireEvent.pointerDown(tablist, { button: 0, clientY: 100, pointerId: 1 });
		fireEvent.pointerMove(tablist, { clientY: 400, pointerId: 1 });

		expect(sheet.style.translate).toBe('0 300px');

		fireEvent.pointerUp(tablist, { clientY: 400, pointerId: 1 });

		expect(sheet.style.translate).toBe('0 300px');

		await vi.waitFor(() => {
			expect(sheet).toHaveProperty('open', false);
		});
		expect(mounted.view.getState().isOverlayOpen).toBe(true);

		opener.click();

		expect(sheet.style.translate).toBe('');
	});
});
