import type { PlayerStore, PlayerUrls, Track, TrackDetail } from '@xsynaptic/plazmoid-core';
import type { StoreApi } from 'zustand/vanilla';

import { createMemoryStorage } from '@xsynaptic/plazmoid-core';
import { createMockEngine, createWritablePlayerStore } from '@xsynaptic/plazmoid-core/testing';

import type { PlayerRoot } from '#elements/player-root.ts';
import type { ViewStoreOptions } from '#view/view-store.ts';

import { definePlayerElements } from '#elements/define.ts';
import { defaultIcons } from '#icons.ts';
import { defaultLabels } from '#labels.ts';
import { createViewStore } from '#view/view-store.ts';

const testUrls: PlayerUrls = {
	stream: ({ trackId }) =>
		Promise.resolve({ sources: [{ url: `https://api.test/${trackId}` }], status: 'ok' }),
};

export function landDetail(
	store: StoreApi<PlayerStore>,
	trackId: string,
	detail: TrackDetail,
): void {
	store.setState({ details: new Map(store.getState().details).set(trackId, detail) });
}

export interface MountOptions {
	attributes?: Record<string, string>;
	root?: Partial<
		Pick<
			PlayerRoot,
			| 'icons'
			| 'isArtworkEnabled'
			| 'isOverlayEnabled'
			| 'isPanelEnabled'
			| 'isScopeEnabled'
			| 'isWaveformTransportEnabled'
			| 'labels'
			| 'onPress'
			| 'onTrackMenu'
			| 'panelControls'
			| 'queueHeader'
			| 'renderCueMetadata'
			| 'renderTrackMetadata'
		>
	>;
	view?: Omit<ViewStoreOptions, 'storage'>;
}

export function mount<Tag extends keyof HTMLElementTagNameMap>(
	tag: Tag,
	{ attributes = {}, root: rootProperties = {}, view: viewOptions = {} }: MountOptions = {},
) {
	// Defined first, so a root created here is upgraded before any part reads its options
	definePlayerElements();

	const fake = createMockEngine();
	const store = createWritablePlayerStore({
		createEngine: fake.createEngine,
		storage: createMemoryStorage(),
	});
	const view = createViewStore({ ...viewOptions, storage: createMemoryStorage() });
	const root = document.createElement('pzm-root');
	const part = document.createElement(tag);

	for (const [name, value] of Object.entries(attributes)) part.setAttribute(name, value);

	store.getState().configure({ urls: testUrls });
	root.icons = defaultIcons;
	root.labels = defaultLabels;
	Object.assign(root, rootProperties);
	root.store = store;
	root.view = view;
	root.append(part);
	document.body.append(root);

	return { fake, part, root, store, view };
}

// No duration unless a test names one, so the clock can be seen waiting on metadata
export function sampleTrack(trackId: string, overrides: Partial<Track> = {}): Track {
	return {
		artistLine: 'Forest Signal',
		releaseTitle: 'Winter Transmissions',
		title: `Mix ${trackId}`,
		trackId,
		...overrides,
	};
}
