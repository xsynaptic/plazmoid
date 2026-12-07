import type { PlayerStoreApi } from '@xsynaptic/plazmoid-core';

import { fc } from '@fast-check/vitest';
import { getAllByRole, getByRole } from '@testing-library/dom';
import { displayedTrack } from '@xsynaptic/plazmoid-core';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import type { TrackMenuRequest } from '#types.ts';
import type { ViewStoreApi } from '#view/view-store.ts';

import { trayModule } from '#elements/tray/tray-module.ts';
import { mount, sampleTrack } from '#test/mount.ts';

const stepKinds = [
	'close-tray',
	'load',
	'move-row',
	'open-tray',
	'play',
	'press-bar',
	'press-row',
	'remove-row',
] as const;

type Ending = 'row-left' | 'superseded' | 'track-changed' | 'tray-closed';

interface LiveRequest {
	index: number;
	queueId: string | undefined;
	trackId: string | undefined;
}

interface MenuRun {
	bar: HTMLElement;
	part: HTMLElement;
	requests: () => Array<TrackMenuRequest>;
	root: HTMLElement;
	store: PlayerStoreApi;
	view: ViewStoreApi;
}

interface MenuStep {
	kind: (typeof stepKinds)[number];
	slot: number;
	trackIds: Array<string>;
}

const smallTrackPool = ['a', 'b', 'c', 'd'];

const trackIdSets = fc.uniqueArray(fc.constantFrom(...smallTrackPool), {
	maxLength: smallTrackPool.length,
});

const menuSteps = fc.array(
	fc.record(
		{
			kind: fc.constantFrom(...stepKinds),
			slot: fc.nat({ max: smallTrackPool.length - 1 }),
			trackIds: trackIdSets,
		},
		{ noNullPrototype: true },
	),
	{ maxLength: 30, minLength: 1, size: 'max' },
);

function mountMenus(): MenuRun {
	const onTrackMenu = vi.fn<(request: TrackMenuRequest) => void>();
	const { part, root, store, view } = mount('pzm-queue-button', { root: { onTrackMenu } });
	const bar = document.createElement('pzm-track-menu-button');

	root.append(bar);
	store.getState().loadQueue(smallTrackPool.map((trackId) => sampleTrack(trackId)));

	return {
		bar,
		part,
		requests: () => onTrackMenu.mock.calls.map(([request]) => request),
		root,
		store,
		view,
	};
}

// A timer poll stretches under load; the preloaded tray lands within a microtask
async function settleTray(part: HTMLElement): Promise<void> {
	for (let hop = 0; hop < 4; hop += 1) await Promise.resolve();

	if (!part.querySelector('pzm-tray')?.firstElementChild) {
		throw new Error('The tray has not arrived');
	}
}

function act(run: MenuRun, step: MenuStep): LiveRequest | undefined {
	const { queue } = run.store.getState();
	const row = step.slot % Math.max(queue.length, 1);
	const track = queue[row];

	switch (step.kind) {
		case 'close-tray': {
			run.view.getState().setTrayOpen(false);
			return undefined;
		}
		case 'load': {
			run.store.getState().loadQueue(step.trackIds.map((trackId) => sampleTrack(trackId)));
			return undefined;
		}
		case 'move-row': {
			if (track) run.store.getState().moveTrack(row, 0);
			return undefined;
		}
		case 'open-tray': {
			run.view.getState().setTrayOpen(true);
			return undefined;
		}
		case 'play': {
			if (track) run.store.getState().playAt(row);
			return undefined;
		}
		case 'press-bar': {
			return pressBar(run);
		}
		case 'press-row': {
			return pressRow(run, row);
		}
		case 'remove-row': {
			if (track) run.store.getState().removeAt(row);
			return undefined;
		}
	}
}

function pressBar({ bar, requests, store }: MenuRun): LiveRequest | undefined {
	const shown = displayedTrack(store.getState());

	getByRole(bar, 'button').click();
	if (!shown) return undefined;

	return { index: requests().length - 1, queueId: undefined, trackId: shown.trackId };
}

function pressRow({ part, requests, store }: MenuRun, row: number): LiveRequest | undefined {
	const track = store.getState().queue[row];
	const tray = part.querySelector('pzm-tray');
	if (!track || !tray) return undefined;

	getAllByRole(tray, 'button', { name: /^More options/ })[row]?.click();

	return { index: requests().length - 1, queueId: track.queueId, trackId: track.trackId };
}

interface StepResult {
	isTrayClosed: boolean;
	pressed: LiveRequest | undefined;
	queuedIds: Set<string>;
	shownTrackId: string | undefined;
}

function nextLive(
	live: LiveRequest | undefined,
	{ isTrayClosed, pressed, queuedIds, shownTrackId }: StepResult,
): { ending?: Ending; live: LiveRequest | undefined } {
	if (pressed) return live ? { ending: 'superseded', live: pressed } : { live: pressed };
	if (!live) return { live };
	if (live.queueId === undefined) {
		return live.trackId === shownTrackId ? { live } : { ending: 'track-changed', live: undefined };
	}
	if (isTrayClosed) return { ending: 'tray-closed', live: undefined };

	return queuedIds.has(live.queueId) ? { live } : { ending: 'row-left', live: undefined };
}

function liveRequests({ requests, root }: MenuRun) {
	return requests()
		.filter((request) => !request.signal.aborted)
		.map((request) => ({
			isAnchorHeld: request.container.contains(request.anchor),
			isContainerInRoot: root.contains(request.container),
			request,
			trackId: request.trackId,
		}));
}

function expectedLive({ requests }: MenuRun, live: LiveRequest | undefined) {
	const request = live && requests()[live.index];
	if (!request) return [];

	return [{ isAnchorHeld: true, isContainerInRoot: true, request, trackId: live.trackId }];
}

beforeAll(async () => {
	await trayModule.load();
});

afterEach(() => {
	document.body.replaceChildren();
});

// CPU-bound: about 1 s alone, 6 s measured on a machine four times oversubscribed
describe('a track menu request', { timeout: 30_000 }, () => {
	test('is live only while it is the newest, its track is still the one the bar shows or its row is still queued, and the tray around it and the root are still there', async () => {
		const endings = new Map<Ending, number>();

		await fc.assert(
			fc.asyncProperty(menuSteps, async (steps) => {
				const run = mountMenus();

				let live: LiveRequest | undefined;

				for (const step of steps) {
					const pressed = act(run, step);

					if (step.kind === 'open-tray') await settleTray(run.part);

					const next = nextLive(live, {
						isTrayClosed: step.kind === 'close-tray',
						pressed,
						queuedIds: new Set(run.store.getState().queue.map((track) => track.queueId)),
						shownTrackId: displayedTrack(run.store.getState())?.trackId,
					});

					if (next.ending) endings.set(next.ending, (endings.get(next.ending) ?? 0) + 1);
					live = next.live;

					expect(liveRequests(run)).toStrictEqual(expectedLive(run, live));
				}

				run.root.remove();
				await Promise.resolve();

				expect(liveRequests(run)).toStrictEqual([]);

				document.body.replaceChildren();
			}),
		);

		expect(new Set(endings.keys())).toStrictEqual(
			new Set(['row-left', 'superseded', 'track-changed', 'tray-closed']),
		);
	});
});
