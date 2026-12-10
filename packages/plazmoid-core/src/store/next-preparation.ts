import type { StoreApi } from 'zustand/vanilla';

import type { AudioEngine } from '#engine/audio-engine.ts';
import type { PlayerStore } from '#store/player-types.ts';
import type { EngineDiagnostic, PlayerUrls, QueuedTrack, StreamResolution } from '#types.ts';

import { pickSource, resolveStream } from '#store/pick-source.ts';
import { nextTrack } from '#store/selectors.ts';

export interface PickedSource {
	isTypeDeclined: boolean;
	kind: 'picked';
}

export type NextPreparation = ReturnType<typeof createNextPreparation>;

// One trip through resolve then preload; the track object, not its queue id, so a refresh that changes it re-prepares
interface PrepareAttempt {
	source: PickedSource | { kind: 'resolving' };
	track: QueuedTrack;
}

// The idle deck holds only the track next would play, or nothing
export function createNextPreparation({
	api,
	engine,
	report,
}: {
	api: StoreApi<PlayerStore>;
	engine: () => AudioEngine | undefined;
	report: (trackId: string, diagnostic: EngineDiagnostic) => void;
}) {
	const { getState: get, setState: set } = api;

	let preparing: PrepareAttempt | undefined;
	// Held to the crossing, which loads it cold; otherwise a broken stream is asked for on every `timeupdate`
	const unpreparable = new WeakSet<QueuedTrack>();

	function drop(): void {
		if (preparing === undefined) return;

		preparing = undefined;
		engine()?.prepare(undefined);
		set({ preparedQueueId: undefined });
	}

	function giveUp(attempt: PrepareAttempt): void {
		unpreparable.add(attempt.track);
		drop();
	}

	async function resolveInto(
		attempt: PrepareAttempt,
		{ activeEngine, urls }: { activeEngine: AudioEngine; urls: PlayerUrls },
	): Promise<void> {
		let resolution: StreamResolution;

		try {
			resolution = await resolveStream(urls, attempt.track);
		} catch {
			if (preparing === attempt) giveUp(attempt);
			return;
		}

		if (preparing !== attempt) return;

		const picked =
			resolution.status === 'ok'
				? pickSource(resolution.sources, (type) => activeEngine.canPlay(type))
				: undefined;

		if (picked === undefined) {
			giveUp(attempt);
			return;
		}

		attempt.source = { isTypeDeclined: picked.isTypeDeclined, kind: 'picked' };
		activeEngine.prepare(picked.source.url);
	}

	// Every queue action is covered without listing them
	api.subscribe((state) => {
		if (preparing !== undefined && trackAfterCurrent(state) !== preparing.track) drop();
	});

	return {
		// Plays the preload once the idle deck holds this very track; the controller's crossing write clears `preparedQueueId`, so the store changes once
		cross: (track: QueuedTrack) => {
			const activeEngine = engine();
			const attempt = preparing;

			if (!activeEngine || attempt?.track !== track || attempt.source.kind !== 'picked') return;

			const crossed = activeEngine.cross();
			if (crossed === undefined) return;

			preparing = undefined;

			return { crossed, source: attempt.source };
		},
		forget: drop,
		// A preload's failure belongs to the track it was preloading, never to the one playing
		onError: (diagnostic: EngineDiagnostic) => {
			const attempt = preparing;
			if (attempt === undefined) return;

			report(attempt.track.trackId, diagnostic);
			giveUp(attempt);
		},
		// From `timeupdate`, so a queue change that dropped a preload prepares again within a beat, never mid-action
		prepare: () => {
			const activeEngine = engine();
			const state = get();
			const track = trackAfterCurrent(state);
			const { urls } = state;

			if (!activeEngine || preparing !== undefined || track === undefined || !urls) return;
			if (unpreparable.has(track) || !activeEngine.isNearEnd()) return;

			const attempt: PrepareAttempt = { source: { kind: 'resolving' }, track };

			preparing = attempt;
			set({ preparedQueueId: track.queueId });
			void resolveInto(attempt, { activeEngine, urls });
		},
	};
}

function trackAfterCurrent(state: PlayerStore): QueuedTrack | undefined {
	return state.currentIndex === undefined ? undefined : nextTrack(state);
}
