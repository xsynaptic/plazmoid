import { fc, test } from '@fast-check/vitest';
import {
	bindMediaSession,
	createMemoryStorage,
	currentCue,
	displayedDetail,
	displayedTrack,
} from '@xsynaptic/plazmoid-core';
import {
	queueDetailStorageKey,
	queueStorageKey,
	queueTracksStorageKey,
} from '@xsynaptic/plazmoid-core/constants';
import { createMockEngine, createWritablePlayerStore } from '@xsynaptic/plazmoid-core/testing';
import { afterEach, beforeEach, describe, expect, vi } from 'vitest';

import { definePlayerElements } from '#elements/define.ts';
import { defaultIcons } from '#icons.ts';
import { defaultLabels } from '#labels.ts';
import { createViewStore } from '#view/view-store.ts';
import { openPeaks } from '#waveform/waveform-peaks.ts';

const anyJson = fc.jsonValue({ maxDepth: 3 });

function optionalField<Value>(
	valid: fc.Arbitrary<Value>,
	nearMiss: fc.Arbitrary<unknown> = anyJson,
) {
	return fc.option(
		fc.oneof(
			valid.map((value) => ({ isWritten: true, value })),
			anyJson.map((value) => ({ isWritten: false, value })),
			nearMiss.map((value) => ({ isWritten: false, value })),
		),
		{ nil: undefined },
	);
}

function firstOf<Value>(lists: fc.Arbitrary<Array<Value>>): fc.Arbitrary<Value> {
	return lists
		.filter((list): list is [Value, ...Array<Value>] => list.length > 0)
		.map(([first]) => first);
}

function withOneFieldBroken<Value extends object>(written: fc.Arbitrary<Value>) {
	return written.chain((value) =>
		fc
			.record({
				// Negatives are the dangerous case, since a negative length throws
				junk: fc.oneof(
					{ arbitrary: fc.integer({ max: -1, min: -20 }), weight: 4 },
					fc.string(),
					fc.boolean(),
				),
				key: fc.constantFrom(...Object.keys(value)),
			})
			.map(({ junk, key }) => ({ ...value, [key]: junk })),
	);
}

const writtenArtwork = fc.array(
	fc.record(
		{ src: fc.webUrl(), type: fc.constant('image/webp'), width: fc.integer({ max: 1200, min: 1 }) },
		{ noNullPrototype: true, requiredKeys: ['src', 'width'] },
	),
	{ maxLength: 3 },
);

const writtenCuePoints = fc.array(
	fc.record(
		{ artistLine: fc.string(), startSeconds: fc.integer({ max: 600, min: 0 }), title: fc.string() },
		{ noNullPrototype: true },
	),
	{ maxLength: 4 },
);

const writtenLevel = fc.integer({ max: 255, min: 0 });

const writtenWaveform = fc.record(
	{
		bands: fc.record(
			{ medians: fc.tuple(writtenLevel, writtenLevel, writtenLevel) },
			{ noNullPrototype: true },
		),
		formatVersion: fc.integer({ max: 4, min: 0 }),
		mode: fc.constantFrom('average', 'overall'),
		overview: fc.base64String({ maxLength: 400 }),
		pairCount: fc.integer({ max: 20_000, min: 1 }),
		rmsRange: fc.tuple(writtenLevel, writtenLevel),
		sampleRate: fc.integer({ max: 96_000, min: 1 }),
		url: fc.webUrl(),
	},
	{
		noNullPrototype: true,
		requiredKeys: ['formatVersion', 'mode', 'overview', 'pairCount', 'rmsRange', 'sampleRate'],
	},
);

const storedTrackFields = fc.record({
	artwork: optionalField(
		writtenArtwork,
		withOneFieldBroken(firstOf(writtenArtwork)).map((rendition) => [rendition]),
	),
	durationMs: optionalField(fc.integer({ max: 3_600_000, min: 0 })),
	releaseHref: optionalField(fc.constant('/reviews/cosmic-drift/')),
});

const storedDetailFields = fc.record({
	cuePoints: optionalField(
		writtenCuePoints,
		withOneFieldBroken(firstOf(writtenCuePoints)).map((cue) => [cue]),
	),
	trackCount: optionalField(fc.integer({ max: 40, min: 0 })),
	waveform: optionalField(writtenWaveform, withOneFieldBroken(writtenWaveform)),
});

type StoredFields = Record<string, undefined | { isWritten: boolean; value: unknown }>;

function toStored(fields: StoredFields): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(fields).flatMap(([key, field]) => (field ? [[key, field.value]] : [])),
	);
}

function writtenFields(fields: StoredFields): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(fields).flatMap(([key, field]) =>
			field?.isWritten ? [[key, field.value]] : [],
		),
	);
}

function restore(
	trackFields: StoredFields,
	detailFields: StoredFields,
	currentTimeSeconds: number,
) {
	const storage = createMemoryStorage();
	const track = {
		artistLine: 'Nebula Drift',
		releaseTitle: 'Cosmic Drift',
		title: 'Track a',
		trackId: 'a',
		...toStored(trackFields),
	};

	storage.setItem(
		queueStorageKey,
		JSON.stringify({ currentIndex: 0, currentTimeSeconds, trackIds: ['a'] }),
	);
	storage.setItem(queueTracksStorageKey, JSON.stringify({ a: track }));
	storage.setItem(queueDetailStorageKey, JSON.stringify({ a: toStored(detailFields) }));

	return createWritablePlayerStore({ createEngine: createMockEngine().createEngine, storage });
}

beforeEach(() => {
	definePlayerElements();
	// happy-dom has no media session; this stub throws on non-finite values like browsers do
	const mediaSession = {
		metadata: undefined,
		playbackState: 'none',
		setActionHandler: vi.fn(),
		setPositionState: (state?: MediaPositionState) => {
			if (state === undefined) return;
			if ([state.duration, state.position].some((value) => !Number.isFinite(value))) {
				throw new TypeError('setPositionState takes finite values');
			}
		},
	};

	vi.stubGlobal('navigator', Object.create(navigator, { mediaSession: { value: mediaSession } }));
	// `new Object(init)` returns `init` itself, which is all we read
	vi.stubGlobal('MediaMetadata', Object);
});

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});

describe('restoring a stored queue', () => {
	test.prop([storedTrackFields, storedDetailFields, fc.integer({ max: 900, min: 0 })])(
		'whatever sits in the optional fields, the restored queue keeps what it wrote',
		(trackFields, detailFields, currentTimeSeconds) => {
			const state = restore(trackFields, detailFields, currentTimeSeconds).getState();
			const track = displayedTrack(state);
			const detail = displayedDetail(state);

			expect(track?.trackId).toBe('a');

			expect(track).toMatchObject(writtenFields(trackFields));
			expect(detail).toMatchObject(writtenFields(detailFields));
		},
	);

	test.prop([storedTrackFields, storedDetailFields, fc.integer({ max: 900, min: 0 })], {
		numRuns: 20,
	})(
		'whatever sits in the optional fields, the player mounts',
		(trackFields, detailFields, currentTimeSeconds) => {
			const store = restore(trackFields, detailFields, currentTimeSeconds);
			const state = store.getState();
			const detail = displayedDetail(state);
			const unbind = bindMediaSession(store);
			const root = document.createElement('pzm-root');

			root.icons = defaultIcons;
			root.labels = defaultLabels;
			root.store = store;
			root.view = createViewStore({ storage: createMemoryStorage() });
			root.append(document.createElement('pzm-bar'));
			document.body.append(root);
			currentCue(state);
			if (detail?.waveform?.url !== undefined) openPeaks(detail.waveform.url, detail.waveform);

			root.remove();
			unbind();
		},
	);
});
