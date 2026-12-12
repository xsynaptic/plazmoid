import type { PeaksSource } from '@xsynaptic/plazmoid-ui';

import { getByRole } from '@testing-library/dom';
import { PzmWaveform } from '@xsynaptic/plazmoid-ui';
import { formatVersion } from '@xsynaptic/plazmoid-wavedata';
import { afterEach, assert, describe, expect, test, vi } from 'vitest';

import type { MountOptions } from '#test/mount.ts';

import { panelSurfaceModule } from '#elements/panel/panel-module.ts';
import { defaultLabels } from '#labels.ts';
import { LazyModuleError } from '#lib/lazy-module.ts';
import { landDetail, mount, sampleTrack } from '#test/mount.ts';
import { chunkOf, offline, sampleWaveform, stubWavedataFetch } from '#test/wavedata.ts';

function mountPanel(root: NonNullable<MountOptions['root']> = {}) {
	const mounted = mount('pzm-panel', { root });

	mounted.store
		.getState()
		.playQueue(
			[sampleTrack('a', { durationMs: 200_000 }), sampleTrack('b', { durationMs: 200_000 })],
			'a',
		);

	for (const trackId of ['a', 'b']) {
		landDetail(mounted.store, trackId, { waveform: sampleWaveform(trackId) });
	}

	return mounted;
}

async function openPanel({ part, view }: ReturnType<typeof mountPanel>): Promise<PzmWaveform> {
	view.getState().setPanelOpen(true);

	return vi.waitFor(() => {
		const waveform = part.querySelector('pzm-waveform');

		if (!(waveform instanceof PzmWaveform)) throw new TypeError('The panel has no waveform yet');

		return waveform;
	});
}

function previousSource(waveform: PzmWaveform): PeaksSource {
	const source = waveform.previousWave?.source;
	assert(source, 'The previous wave has no source');

	return source;
}

function nextLabel(waveform: PzmWaveform): string | undefined {
	return waveform.nextWave?.markers?.[0]?.label;
}

afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

describe('<pzm-panel>', () => {
	test("stays plain in the bar when the root sets the overlay's panel in a screen", async () => {
		const mounted = mountPanel({ isOverlayPanelScreen: true });

		await openPanel(mounted);

		expect(mounted.part.querySelector('.pzm-panel')?.classList.contains('pzm-screen')).toBe(false);
	});

	test('holds nothing until it opens, and nothing again once closed', async () => {
		const mounted = mountPanel();

		expect(mounted.part.childElementCount).toBe(0);

		await openPanel(mounted);
		mounted.view.getState().setPanelOpen(false);

		expect(mounted.part.childElementCount).toBe(0);
	});

	test('keeps its waveform and its bindings across a same-task reconnect', async () => {
		const mounted = mountPanel();
		const waveform = await openPanel(mounted);
		const target = document.createElement('div');

		document.documentElement.append(mounted.root);
		document.body.append(target);
		target.replaceWith(mounted.root);
		await Promise.resolve();

		expect(mounted.part.querySelector('pzm-waveform')).toBe(waveform);

		mounted.fake.callbacks.current?.onTime(40);
		expect(waveform.value).toBe(40);
	});

	test('draws the next track from its own peaks, and keeps the one it has through a zoom', async () => {
		const { urls } = stubWavedataFetch(offline);
		const mounted = mountPanel();
		const waveform = await openPanel(mounted);
		const peaks = waveform.source?.peaks;

		mounted.view.getState().setPanelZoom(105);
		expect(waveform.source?.peaks).toBe(peaks);

		mounted.store.getState().next();
		expect(waveform.source?.peaks).not.toBe(peaks);

		void waveform.source?.request(0, 1);
		expect(urls()).toStrictEqual(['https://files.test/waveform/b.wavedata']);
	});

	test('fetches the first chunk of the track preloading next, before the crossing', async () => {
		const { urls } = stubWavedataFetch(offline);
		// Tracks of its own, since the readers outlive a test
		const mounted = mount('pzm-panel');
		const tracks = ['playing-now', 'playing-next'];

		mounted.store.getState().playQueue(
			tracks.map((trackId) => sampleTrack(trackId, { durationMs: 200_000 })),
			'playing-now',
		);
		for (const trackId of tracks) {
			landDetail(mounted.store, trackId, { waveform: sampleWaveform(trackId) });
		}

		await openPanel(mounted);
		expect(urls()).toStrictEqual([]);

		mounted.store.setState({ preparedQueueId: mounted.store.getState().queue[1]?.queueId });
		expect(urls()).toStrictEqual(['https://files.test/waveform/playing-next.wavedata']);
	});

	test('draws the next track after the current one with its start labelled, and follows a reorder', async () => {
		const { urls } = stubWavedataFetch(offline);
		const mounted = mount('pzm-panel');
		const tracks = ['queued-first', 'queued-second', 'queued-third'];

		mounted.store.getState().playQueue(
			tracks.map((trackId) => sampleTrack(trackId, { durationMs: 200_000 })),
			'queued-first',
		);
		for (const trackId of tracks) {
			landDetail(mounted.store, trackId, { waveform: sampleWaveform(trackId) });
		}

		const waveform = await openPanel(mounted);

		expect(waveform.markers.at(-1)?.label).toBe('Forest Signal - Mix queued-first');
		expect(nextLabel(waveform)).toBe('Forest Signal - Mix queued-second');
		expect(waveform.previousWave).toBeUndefined();

		void waveform.nextWave?.source?.request(0, 1);
		expect(urls()).toContain('https://files.test/waveform/queued-second.wavedata');

		const [first = '', second = '', third = ''] = mounted.store
			.getState()
			.queue.map(({ queueId }) => queueId);

		mounted.store.getState().setQueueOrder([first, third, second]);
		expect(nextLabel(waveform)).toBe('Forest Signal - Mix queued-third');
	});

	test('draws the next track as pending until its detail arrives', async () => {
		const { promise: unsettled } = Promise.withResolvers<never>();

		stubWavedataFetch(offline);
		const mounted = mount('pzm-panel');

		mounted.store.getState().configure({
			urls: {
				detail: () => unsettled,
				stream: () => unsettled,
			},
		});
		mounted.store.getState().playQueue(
			['waited-now', 'waited-next'].map((trackId) => sampleTrack(trackId, { durationMs: 200_000 })),
			'waited-now',
		);

		const waveform = await openPanel(mounted);

		expect(waveform.nextWave?.source?.pending(0, 10)).toEqual([[0, 200]]);

		landDetail(mounted.store, 'waited-next', { waveform: sampleWaveform('waited-next') });
		expect(waveform.nextWave?.source?.pending(0, 10)).toEqual([[0, 81.92]]);
	});

	test('names a cued track by its first cue when that cue starts at 0, not by the track', async () => {
		const mounted = mountPanel();

		landDetail(mounted.store, 'a', {
			cuePoints: [
				{ artistLine: 'Lake Choir', startSeconds: 0, title: 'Opening' },
				{ artistLine: 'Lake Choir', startSeconds: 90, title: 'Second' },
			],
			waveform: sampleWaveform('a'),
		});

		const waveform = await openPanel(mounted);
		const now = mounted.part.querySelector('.pzm-panel-now');

		expect(waveform.markers.map(({ label }) => label)).toStrictEqual([
			'Lake Choir - Opening',
			'Lake Choir - Second',
		]);
		await vi.waitFor(() => {
			expect(now?.textContent).toBe('Lake Choir - Opening');
		});
	});

	test('counts a first cue within a few frames as the track start, and labels a later one apart', async () => {
		const mounted = mountPanel();
		const cuedAt = (startSeconds: number) => {
			landDetail(mounted.store, 'a', {
				cuePoints: [{ artistLine: '', startSeconds, title: 'Opening' }],
				waveform: sampleWaveform('a'),
			});
		};

		cuedAt(0.0133);
		const waveform = await openPanel(mounted);

		expect(waveform.markers.map(({ label, start }) => [label, start])).toStrictEqual([
			['Opening', 0],
		]);

		cuedAt(12);
		expect(waveform.markers.map(({ label, start }) => [label, start])).toStrictEqual([
			['Forest Signal - Mix a', 0],
			['Opening', 12],
		]);
	});

	test('draws the previous track from the reader cache alone, never fetching it', async () => {
		const { urls } = stubWavedataFetch(offline);
		const mounted = mount('pzm-panel');
		const tracks = ['behind-unseen', 'behind-shown', 'behind-now'];

		mounted.store.getState().playQueue(
			tracks.map((trackId) => sampleTrack(trackId, { durationMs: 200_000 })),
			'behind-shown',
		);
		for (const trackId of tracks) {
			landDetail(mounted.store, trackId, { waveform: sampleWaveform(trackId) });
		}

		const waveform = await openPanel(mounted);
		const peaks = waveform.source?.peaks;

		expect(waveform.previousWave?.source?.peaks).toBeUndefined();

		mounted.store.getState().next();

		const source = previousSource(waveform);
		const asked = urls();

		expect(source.peaks).toBe(peaks);
		void source.request(0, 200);
		expect(urls()).toStrictEqual(asked);
		expect(source.pending(0, 200)).toEqual([]);
		expect(urls().filter((url) => url.includes('behind-unseen'))).toStrictEqual([]);
	});

	test('draws a chunk of the previous track that lands after the crossing', async () => {
		const { promise: inFlight, resolve: land } = Promise.withResolvers<Response>();

		stubWavedataFetch((url) => (url.includes('crossed-from') ? inFlight : offline()));
		const mounted = mount('pzm-panel');
		const tracks = ['crossed-from', 'crossed-to'];

		mounted.store.getState().playQueue(
			tracks.map((trackId) => sampleTrack(trackId, { durationMs: 200_000 })),
			'crossed-from',
		);
		for (const trackId of tracks) {
			landDetail(mounted.store, trackId, { waveform: sampleWaveform(trackId) });
		}

		const waveform = await openPanel(mounted);

		void waveform.source?.request(0, 10);
		mounted.store.getState().next();

		const crossed = previousSource(waveform);
		const landing = crossed.request(0, 10);

		expect(landing).toBeInstanceOf(Promise);
		expect(crossed.request(0, 10)).toBe(landing);

		land(chunkOf(7));
		await landing;
		expect(crossed.peaks?.samples[0]).toBe(7);
		expect(crossed.request(0, 10)).toBeUndefined();
	});

	test('tints both neighbours with their own bands', async () => {
		stubWavedataFetch(offline);
		const mounted = mount('pzm-panel');
		const tracks = ['banded-behind', 'banded-now', 'banded-ahead'];

		mounted.store.getState().playQueue(
			tracks.map((trackId) => sampleTrack(trackId, { durationMs: 200_000 })),
			'banded-behind',
		);
		landDetail(mounted.store, 'banded-behind', {
			waveform: sampleWaveform('banded-behind', { bands: { medians: [180, 140, 100] } }),
		});
		landDetail(mounted.store, 'banded-now', { waveform: sampleWaveform('banded-now') });
		landDetail(mounted.store, 'banded-ahead', {
			waveform: sampleWaveform('banded-ahead', { bands: { medians: [170, 130, 90] } }),
		});

		const waveform = await openPanel(mounted);

		mounted.store.getState().next();
		expect(waveform.previousWave?.source?.bands?.medians).toEqual([180, 140, 100]);
		expect(waveform.nextWave?.source?.bands?.medians).toEqual([170, 130, 90]);
		expect(waveform.source?.bands).toBeUndefined();
	});

	test('keeps the shown reader through two reorders, so the track behind still draws after the next', async () => {
		stubWavedataFetch(offline);
		const mounted = mount('pzm-panel');
		const tracks = ['kept-now', 'kept-b', 'kept-c', 'kept-d'];

		mounted.store.getState().playQueue(
			tracks.map((trackId) => sampleTrack(trackId, { durationMs: 200_000 })),
			'kept-now',
		);
		for (const trackId of tracks) {
			landDetail(mounted.store, trackId, { waveform: sampleWaveform(trackId) });
		}

		const waveform = await openPanel(mounted);
		const peaks = waveform.source?.peaks;
		const [now, b, c, d] = mounted.store.getState().queue.map(({ queueId }) => queueId);
		assert(now && b && c && d, 'The queue lost a track');

		mounted.store.getState().setQueueOrder([now, c, b, d]);
		mounted.store.getState().setQueueOrder([now, d, b, c]);
		mounted.store.getState().next();
		expect(waveform.previousWave?.source?.peaks).toBe(peaks);
	});

	test('opens no reader for a descriptor of a format version it does not know', async () => {
		const { urls } = stubWavedataFetch(offline);
		const mounted = mount('pzm-panel');

		mounted.store.getState().playQueue([sampleTrack('a', { durationMs: 200_000 })], 'a');
		landDetail(mounted.store, 'a', {
			waveform: sampleWaveform('a', { formatVersion: formatVersion + 1 }),
		});

		const waveform = await openPanel(mounted);

		expect(waveform.source).toBeUndefined();
		expect(urls()).toStrictEqual([]);
	});

	test('opens no reader for a descriptor without an address, which carries the overview alone', async () => {
		const { urls } = stubWavedataFetch(offline);
		const mounted = mount('pzm-panel');
		const { url: _url, ...overviewOnly } = sampleWaveform('a');

		mounted.store.getState().playQueue([sampleTrack('a', { durationMs: 200_000 })], 'a');
		landDetail(mounted.store, 'a', { waveform: overviewOnly });

		const waveform = await openPanel(mounted);

		expect(waveform.source).toBeUndefined();
		expect(urls()).toStrictEqual([]);
	});

	test('settles a request for a failed chunk as its wait ends, so asking again lands the samples', async () => {
		const responses = [offline, () => chunkOf(7)];
		const { chunkRequests } = stubWavedataFetch(() => (responses.shift() ?? offline)());

		const waveform = await openPanel(mountPanel());
		const source = await vi.waitFor(() => {
			if (!waveform.source) throw new Error('The peaks have not opened yet');

			return waveform.source;
		});
		const settled = vi.fn();

		vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });

		void Promise.resolve(source.request(0, 10)).then(settled);
		await vi.advanceTimersByTimeAsync(0);
		expect(settled).not.toHaveBeenCalled();
		expect(source.pending(0, 10)).toEqual([[0, 81.92]]);

		await vi.runOnlyPendingTimersAsync();
		expect(settled).toHaveBeenCalledOnce();
		expect(chunkRequests()).toBe(1);

		await source.request(0, 10);
		expect(chunkRequests()).toBe(2);
		expect(waveform.source?.peaks?.samples[0]).toBe(7);

		void source.request(0, 10);
		expect(source.pending(0, 10)).toEqual([]);
	});

	test('closes and reports the failure when its surface fails to arrive', async () => {
		const offline = new LazyModuleError('panel', 'offline');
		const reportError = vi.fn();

		vi.spyOn(panelSurfaceModule, 'load').mockRejectedValueOnce(offline);
		vi.stubGlobal('reportError', reportError);

		const mounted = mountPanel();

		mounted.view.getState().setPanelOpen(true);

		await vi.waitFor(() => {
			expect(mounted.view.getState().isPanelOpen).toBe(false);
		});
		expect(mounted.part.childElementCount).toBe(0);
		expect(reportError).toHaveBeenCalledWith(offline);
	});

	test('tints the loaded track with its bands and draws its body', async () => {
		stubWavedataFetch(offline);

		const mounted = mount('pzm-panel');

		mounted.store.getState().playQueue([sampleTrack('a', { durationMs: 200_000 })], 'a');
		landDetail(mounted.store, 'a', {
			waveform: sampleWaveform('tinted', {
				bands: { medians: [180, 140, 100] },
				rmsRange: [0, 255],
			}),
		});

		const waveform = await openPanel(mounted);

		expect(waveform.source?.bands).toMatchObject({ bandCount: 3, framesPerSecond: 25 });
		expect(waveform.source?.bands?.medians).toEqual([180, 140, 100]);
		expect(waveform.source?.peaks?.rms).toHaveLength(20_000);
		expect(waveform.source?.peaks?.rmsRange).toEqual([0, 128]);
	});

	test('seeks once to where the waveform commits, and names the group and its slider', async () => {
		const mounted = mountPanel();
		const waveform = await openPanel(mounted);

		expect(getByRole(mounted.part, 'group', { name: defaultLabels.waveformPanel })).toBeDefined();
		expect(waveform.getAttribute('aria-label')).toBe(defaultLabels.waveformSeek);

		waveform.value = 40;
		waveform.dispatchEvent(new Event('change'));

		expect(mounted.fake.engine.seek.mock.calls).toEqual([[40]]);
	});

	test('stops zooming at the last level without dropping focus', async () => {
		const mounted = mountPanel();

		mounted.view.getState().setPanelZoom(240);
		await openPanel(mounted);

		const zoomIn = getByRole(mounted.part, 'button', { name: defaultLabels.zoomIn });
		const zoomOut = getByRole(mounted.part, 'button', { name: defaultLabels.zoomOut });

		expect(zoomIn.getAttribute('aria-disabled')).toBe('true');

		zoomIn.click();
		expect(mounted.view.getState().panelPxPerSecond).toBe(240);

		zoomOut.click();
		expect(mounted.view.getState().panelPxPerSecond).toBe(160);
		expect(zoomIn.hasAttribute('aria-disabled')).toBe(false);
	});

	test('takes a gesture between two levels and leaves both buttons live', async () => {
		const mounted = mountPanel();
		const waveform = await openPanel(mounted);

		expect([waveform.zoomable, waveform.zoomMin, waveform.zoomMax]).toEqual([true, 20, 240]);

		waveform.zoom = 239;
		waveform.dispatchEvent(new Event('pzm-zoom'));

		const zoomIn = getByRole(mounted.part, 'button', { name: defaultLabels.zoomIn });

		expect(mounted.view.getState().panelPxPerSecond).toBe(239);
		expect(zoomIn.hasAttribute('aria-disabled')).toBe(false);

		zoomIn.click();
		expect(mounted.view.getState().panelPxPerSecond).toBe(240);
		expect(waveform.zoom).toBe(240);
		expect(zoomIn.getAttribute('aria-disabled')).toBe('true');
	});
});
