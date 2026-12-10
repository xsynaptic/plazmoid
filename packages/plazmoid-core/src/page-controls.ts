import type { PlayerPress } from '#player-press.ts';
import type { PlayerStore, PlayerStoreApi } from '#store/player-types.ts';
import type { Track } from '#types.ts';

import {
	controlSelector,
	cueCurrentAttribute,
	cueSecondsAttribute,
	cueTrackAttribute,
	heldPressAttribute,
	heldPressSelector,
	loadedAttribute,
	payloadAttribute,
	payloadSelector,
	playFromAttribute,
	playingAttribute,
	playTrackAttribute,
	playTracksAttribute,
	queuedAttribute,
	queueTrackAttribute,
	queueTracksAttribute,
	trackIdAttribute,
} from '#constants.ts';
import { bind } from '#lib/bind.ts';
import { guarded } from '#lib/guarded.ts';
import { togglePress } from '#player-press.ts';
import { resolveTracks } from '#store/resolve-tracks.ts';
import { currentCue, loadedTrack } from '#store/selectors.ts';
import { toStoredTrack } from '#store/stored-shapes.ts';

export interface PageControls {
	refresh: () => void;
	unbind: () => void;
}

interface PageControlOptions {
	onPress?: ((press: PlayerPress) => void) | undefined;
}

interface RowPress {
	land: (store: PlayerStoreApi, tracks: Array<Track>) => PlayerPress | undefined;
	trackIds: ReadonlyArray<string>;
}

interface RowState {
	cueStartSeconds: number | undefined;
	isPlaying: boolean;
	queuedIds: string;
	trackId: string | undefined;
}

// One delegated listener, so pages ship no player script and survive the client router's scripts-run-once model
export function bindPageControls(
	store: PlayerStoreApi,
	page: Document,
	{ onPress }: PageControlOptions = {},
): PageControls {
	const connection = new AbortController();
	const { signal } = connection;
	const readPayload = payloadReader(page);
	const selectRowState = rowStateSelector();
	const report = guarded((press: PlayerPress | undefined) => {
		if (press) onPress?.(press);
	});

	let latestPress = 0;

	const land = (press: RowPress, tracks: Array<Track>): void => {
		report(press.land(store, tracks));
	};

	const landResolved = async (
		press: RowPress,
		payload: Array<Track>,
		resolving: Promise<Array<Track> | undefined>,
	): Promise<void> => {
		const pressNumber = latestPress;
		let resolved: Array<Track>;

		try {
			resolved = (await resolving) ?? [];
		} catch {
			return;
		}

		if (pressNumber !== latestPress || signal.aborted) return;

		land(press, tracksWithIds(press.trackIds, [...payload, ...resolved]));
	};

	const gather = (press: RowPress, payload: Array<Track>): void => {
		const missingIds = idsMissingFrom(press.trackIds, payload);
		const resolve = store.getState().urls?.tracks;

		// Stays synchronous when the payload holds every row, so playback starts inside the click
		if (!resolve || missingIds.length === 0) {
			land(press, tracksWithIds(press.trackIds, payload));
			return;
		}

		void landResolved(press, payload, resolveTracks(resolve, missingIds));
	};

	const dispatchControl = (target: Element | undefined): void => {
		const control = target?.closest(controlSelector);
		if (!control) return;

		latestPress += 1;

		// A page without a payload can still pause or jump to what is queued
		const payload = readPayload() ?? [];
		const press = pressControl(store.getState(), control, payload);

		if (press && 'land' in press) {
			gather(press, payload);
			return;
		}

		report(press);
	};

	// A queue restored from storage can predate this build; a press on a track already queued jumps to the stored copy
	const refreshQueue = (): void => {
		const tracks = readPayload();
		if (tracks) store.getState().refreshQueue(tracks);
	};

	// A change re-marks only the rows it touches, so rows added to the page wait for `refresh`
	let marked: RowState | undefined;

	const mark = (rowState: RowState): void => {
		if (marked) markChanges(page, marked, rowState);
		else markRows(page, rowState);

		marked = rowState;
	};

	refreshQueue();
	bind(store, selectRowState, mark, signal);
	page.addEventListener(
		'click',
		(event) => {
			dispatchControl(event.target instanceof Element ? event.target : undefined);
		},
		{ signal },
	);

	const held = page.querySelector(heldPressSelector);

	held?.removeAttribute(heldPressAttribute);
	dispatchControl(held ?? undefined);

	return {
		refresh: () => {
			refreshQueue();
			marked = undefined;
			mark(selectRowState(store.getState()));
		},
		unbind: () => {
			connection.abort();
		},
	};
}

function attribute(element: Element, name: string): string | undefined {
	return element.getAttribute(name) ?? undefined;
}

function queueChanges(before: string, after: string): Array<string> {
	if (before === after) return [];

	const queuedBefore = new Set(splitIds(before));
	const queuedAfter = new Set(splitIds(after));

	return [...queuedBefore, ...queuedAfter].filter(
		(trackId) => queuedBefore.has(trackId) !== queuedAfter.has(trackId),
	);
}

function splitIds(joined: string): Array<string> {
	return joined === '' ? [] : joined.split(' ');
}

function withValue(name: string, values: Iterable<string>): string {
	return Array.from(values, (value) => `[${CSS.escape(name)}="${CSS.escape(value)}"]`).join(',');
}

function idsMissingFrom(
	trackIds: ReadonlyArray<string>,
	tracks: ReadonlyArray<Track>,
): Array<string> {
	return [...new Set(trackIds)].filter((trackId) => !trackWithId(trackId, tracks));
}

function isGroupLoaded(control: Element, trackId: string | undefined): boolean {
	if (trackId === undefined) return false;

	const playFrom = attribute(control, playFromAttribute);
	if (playFrom !== undefined) return playFrom === trackId;

	return groupIds(control).includes(trackId);
}

function groupIds(control: Element): Array<string> {
	return (attribute(control, playTracksAttribute) ?? '').split(' ');
}

function changedTrackIds(before: RowState, after: RowState): Set<string> {
	const changed = new Set(queueChanges(before.queuedIds, after.queuedIds));
	if (before.trackId === after.trackId && before.isPlaying === after.isPlaying) return changed;

	for (const trackId of [before.trackId, after.trackId]) {
		if (trackId !== undefined) changed.add(trackId);
	}

	return changed;
}

function markChanges(page: Document, before: RowState, after: RowState): void {
	const isTrackChanged = before.trackId !== after.trackId;
	const trackIds = changedTrackIds(before, after);

	if (trackIds.size > 0) {
		markTrackRows(page.querySelectorAll(withValue(trackIdAttribute, trackIds)), after);
	}
	if (isTrackChanged || before.cueStartSeconds !== after.cueStartSeconds) {
		const trackIdsWithCues = [before.trackId, after.trackId].filter(
			(trackId) => trackId !== undefined,
		);

		if (trackIdsWithCues.length > 0) {
			markCueRows(page.querySelectorAll(withValue(cueTrackAttribute, trackIdsWithCues)), after);
		}
	}
	if (isTrackChanged || before.isPlaying !== after.isPlaying) markTrackGroups(page, after);
}

function markCueRows(lists: Iterable<Element>, { cueStartSeconds, trackId }: RowState): void {
	for (const list of lists) {
		const isLoaded = trackId !== undefined && attribute(list, cueTrackAttribute) === trackId;

		for (const row of list.querySelectorAll(`[${CSS.escape(cueSecondsAttribute)}]`)) {
			row.toggleAttribute(
				cueCurrentAttribute,
				isLoaded && Number(attribute(row, cueSecondsAttribute)) === cueStartSeconds,
			);
		}
	}
}

function markTrackGroups(page: Document, { isPlaying, trackId }: RowState): void {
	for (const group of page.querySelectorAll(`[${CSS.escape(playTracksAttribute)}]`)) {
		group.toggleAttribute(playingAttribute, isPlaying && isGroupLoaded(group, trackId));
	}
}

function markRows(page: Document, state: RowState): void {
	markTrackRows(page.querySelectorAll(`[${CSS.escape(trackIdAttribute)}]`), state);
	markCueRows(page.querySelectorAll(`[${CSS.escape(cueTrackAttribute)}]`), state);
	markTrackGroups(page, state);
}

function markTrackRows(rows: Iterable<Element>, { isPlaying, queuedIds, trackId }: RowState): void {
	const queued = new Set(splitIds(queuedIds));

	for (const row of rows) {
		const rowTrackId = attribute(row, trackIdAttribute);
		const isLoaded = trackId !== undefined && rowTrackId === trackId;
		const isQueued = rowTrackId !== undefined && queued.has(rowTrackId);

		row.toggleAttribute(loadedAttribute, isLoaded);
		row.toggleAttribute(playingAttribute, isLoaded && isPlaying);
		row.toggleAttribute(queuedAttribute, isQueued);

		// The verb only adds, so a queued track leaves the button nothing to do
		for (const button of row.querySelectorAll<HTMLButtonElement>(
			`[${CSS.escape(queueTrackAttribute)}]`,
		)) {
			button.disabled = isQueued;
		}
	}
}

// Parsed once per payload rather than once per click; the string changes with each soft navigation
function payloadReader(page: Document): () => Array<Track> | undefined {
	let parsedSource: string | undefined;
	let parsedTracks: Array<Track> | undefined;

	return () => {
		const payload = page.querySelector(payloadSelector)?.getAttribute(payloadAttribute);
		if (!payload) return;
		if (payload === parsedSource) return parsedTracks;

		parsedSource = payload;

		parsedTracks = parsePayload(payload);

		return parsedTracks;
	};
}

// Checked as a stored track is, since a page from a newer build can land under this one's modules
function parsePayload(payload: string): Array<Track> | undefined {
	let parsed: unknown;

	try {
		parsed = JSON.parse(payload);
	} catch {
		return undefined;
	}

	if (!Array.isArray(parsed)) return undefined;

	return parsed.map((entry) => toStoredTrack(entry)).filter((track) => track !== undefined);
}

function tracksWithIds(ids: ReadonlyArray<string>, tracks: ReadonlyArray<Track>): Array<Track> {
	return ids.map((trackId) => trackWithId(trackId, tracks)).filter((track) => track !== undefined);
}

function trackWithId(trackId: string, tracks: ReadonlyArray<Track>): Track | undefined {
	return tracks.find((track) => track.trackId === trackId);
}

// The nearest verb wins, so a track's own control beats a play-all wrapping it
function pressControl(
	state: PlayerStore,
	control: Element,
	payload: Array<Track>,
): PlayerPress | RowPress | undefined {
	if (control.hasAttribute(playTracksAttribute)) return pressGroup(state, control);

	const queueTracks = attribute(control, queueTracksAttribute);

	if (queueTracks !== undefined) {
		return {
			land: (store, group) => {
				store.getState().queueTracks(group);

				return {
					action: 'queue-tracks',
					origin: 'page',
					trackIds: group.map((track) => track.trackId),
				};
			},
			trackIds: queueTracks.split(' '),
		};
	}

	const queueTrack = attribute(control, queueTrackAttribute);

	if (queueTrack) {
		return {
			land: (store, tracks) => {
				store.getState().queueTracks(tracks);

				return { action: 'queue-track', origin: 'page', trackId: queueTrack };
			},
			trackIds: [queueTrack],
		};
	}

	const playTrack = attribute(control, playTrackAttribute);
	if (!playTrack) return undefined;

	return pressTrack(state, playTrack, payload);
}

function pressGroup(state: PlayerStore, control: Element): PlayerPress | RowPress | undefined {
	if (isGroupLoaded(control, loadedTrack(state)?.trackId)) {
		const toggle = togglePress(state, 'page');

		state.togglePaused();

		return toggle;
	}

	const playFrom = attribute(control, playFromAttribute);

	return {
		land: (store, group) => {
			store.getState().playQueue(group, playFrom);

			const started = loadedTrack(store.getState())?.trackId;
			if (started === undefined) return;

			return {
				action: 'play-tracks',
				origin: 'page',
				trackId: started,
				trackIds: group.map((track) => track.trackId),
			};
		},
		trackIds: groupIds(control),
	};
}

function pressTrack(
	state: PlayerStore,
	trackId: string,
	payload: Array<Track>,
): PlayerPress | RowPress | undefined {
	const press: PlayerPress = { action: 'play-track', origin: 'page', trackId };
	const isInPayload = trackWithId(trackId, payload) !== undefined;

	// An empty queue takes the whole payload, so the rest of the release follows the pressed track
	if (state.queue.length === 0) {
		return {
			land: (store, tracks) => {
				store.getState().playQueue(tracks, trackId);

				return press;
			},
			trackIds: isInPayload ? payload.map((track) => track.trackId) : [trackId],
		};
	}

	// The queue is the store's, so a queued track still plays when the payload lacks it
	const queued = isInPayload ? undefined : trackWithId(trackId, state.queue);

	if (queued) return playPressed(state, queued, press);

	return {
		land: (store, [track]) => {
			if (!track) return press;

			return playPressed(store.getState(), track, press);
		},
		trackIds: [trackId],
	};
}

function playPressed(
	state: PlayerStore,
	track: Track,
	press: PlayerPress,
): PlayerPress | undefined {
	const landed = loadedTrack(state)?.trackId === track.trackId ? togglePress(state, 'page') : press;

	state.playTrack(track);

	return landed;
}

function rowStateSelector(): (state: PlayerStore) => RowState {
	let joinedQueue: PlayerStore['queue'] | undefined;
	let queuedIds = '';

	return (state) => {
		if (state.queue !== joinedQueue) {
			joinedQueue = state.queue;
			queuedIds = state.queue.map((track) => track.trackId).join(' ');
		}

		return {
			cueStartSeconds: currentCue(state)?.startSeconds,
			// Intent rather than sound, matching the bar's play button
			isPlaying: !state.isPaused,
			queuedIds,
			trackId: loadedTrack(state)?.trackId,
		};
	};
}
