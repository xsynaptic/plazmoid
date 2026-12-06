import type { StoreApi } from 'zustand/vanilla';

import type { MetadataIntake } from '#store/metadata-intake.ts';
import type { PlayerStore } from '#store/player-types.ts';
import type { PlayerUrls, Track, TrackDetail } from '#types.ts';

import { retryDelayMs } from '#lib/retry-delay.ts';
import { isSameJson } from '#queue/queue-state.ts';
import { isWindowMoved, windowTracks } from '#store/queue-window.ts';

// A request that brought nothing, so the bar stops waiting and draws its groove
const noDetail: TrackDetail = {};

export function bindQueueDetails(api: StoreApi<PlayerStore>, intake: MetadataIntake): void {
	type DetailRequest =
		{ generation: number; state: 'asking' } | { state: 'answered' } | { state: 'failed' };

	const requests = new Map<string, DetailRequest>();
	let resolveDetail: PlayerUrls['detail'];
	// Goes up each time the resolver changes, so answers from the old one can be ignored
	let generation = 0;
	let failures = 0;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;

	function stopRetry(): void {
		clearTimeout(retryTimer);
		retryTimer = undefined;
	}

	function land(track: Track, detail: TrackDetail | undefined): void {
		const { details } = api.getState();
		const held = details.get(track.trackId);
		// A failed request keeps what storage restored
		const landed = detail ? intake.detail(detail) : (held ?? noDetail);
		if (held !== undefined && isSameJson(held, landed)) return;

		api.setState({ details: new Map(details).set(track.trackId, landed) });
	}

	// A request still out stays after its track leaves, so queuing the track again waits for that answer instead of asking twice
	function forgetUnqueued(): void {
		const { details, queue } = api.getState();
		const queuedIds = new Set(queue.map((track) => track.trackId));

		for (const [trackId, request] of requests) {
			if (queuedIds.has(trackId) || request.state === 'asking') continue;

			requests.delete(trackId);
		}

		if (!hasFailed()) stopRetry();

		// No iterator helpers: Safari before 18.4 lacks them, and a throw here stops the player booting
		const kept = [...details].filter(([trackId]) => queuedIds.has(trackId));
		if (kept.length === details.size) return;

		api.setState({ details: new Map(kept) });
	}

	function hasFailed(): boolean {
		for (const request of requests.values()) {
			if (request.state === 'failed') return true;
		}

		return false;
	}

	function requestWindow(): void {
		const { urls } = api.getState();

		if (urls?.detail !== resolveDetail) {
			resolveDetail = urls?.detail;
			generation += 1;
			failures = 0;
			requests.clear();
			stopRetry();
		}

		if (!resolveDetail) return;

		for (const track of windowTracks(api.getState())) {
			if (requests.has(track.trackId)) continue;

			requests.set(track.trackId, { generation, state: 'asking' });
			void request(resolveDetail, track, generation);
		}
	}

	async function request(
		resolve: NonNullable<PlayerUrls['detail']>,
		track: Track,
		sentUnder: number,
	): Promise<void> {
		let detail: TrackDetail | undefined;
		let isAnswered = true;

		try {
			detail = await resolve(track);
		} catch {
			isAnswered = false;
		}

		const asked = requests.get(track.trackId);
		if (asked?.state !== 'asking' || asked.generation !== sentUnder) return;

		if (api.getState().queue.every((queued) => queued.trackId !== track.trackId)) {
			requests.delete(track.trackId);
			return;
		}

		if (isAnswered) {
			requests.set(track.trackId, { state: 'answered' });
			failures = 0;
			land(track, detail);
			return;
		}

		requests.set(track.trackId, { state: 'failed' });
		land(track, undefined);
		if (retryTimer !== undefined) return;

		failures += 1;
		retryTimer = setTimeout(retry, retryDelayMs(failures));
	}

	function retry(): void {
		retryTimer = undefined;

		for (const [trackId, request] of requests) {
			if (request.state === 'failed') requests.delete(trackId);
		}

		requestWindow();
	}

	function sync(): void {
		forgetUnqueued();
		requestWindow();
	}

	sync();
	api.subscribe((state, previous) => {
		if (isWindowMoved(state, previous)) sync();
	});
}
