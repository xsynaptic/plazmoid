import type { PlayerStorage } from '@xsynaptic/plazmoid-core';

import { readStored, writeStored } from '@xsynaptic/plazmoid-core';

import type { ViewState, ViewStoreApi } from '#view/view-store.ts';

import { panelOpenStorageKey } from '#constants.ts';

export function bindViewPersistence(store: ViewStoreApi, storage: PlayerStorage | undefined): void {
	store.subscribe((state, previous) => {
		if (state.isPanelOpen !== previous.isPanelOpen) {
			writeStored(storage, panelOpenStorageKey, String(state.isPanelOpen));
		}
	});
}

export function readStoredView(
	storage: PlayerStorage | undefined,
): Partial<Pick<ViewState, 'isPanelOpen'>> {
	const panelOpen = readStored(storage, panelOpenStorageKey);
	if (panelOpen === undefined) return {};

	return { isPanelOpen: panelOpen === 'true' };
}
