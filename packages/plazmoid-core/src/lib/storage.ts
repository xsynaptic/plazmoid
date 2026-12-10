export interface PlayerStorage {
	getItem: (key: string) => null | string | undefined;
	removeItem: (key: string) => void;
	setItem: (key: string, value: string) => void;
}

// For a secondary mount, which must neither show the listener's saved queue and volume nor write over them
export function createMemoryStorage(): PlayerStorage {
	const entries = new Map<string, string>();

	return {
		getItem: (key) => entries.get(key),
		removeItem: (key) => {
			entries.delete(key);
		},
		setItem: (key, value) => {
			entries.set(key, value);
		},
	};
}

export function createLocalStorage(namespace: string): PlayerStorage {
	const prefix = `pzm-${namespace}-`;

	return {
		getItem: (key) => localStorage.getItem(prefix + key),
		removeItem: (key) => {
			localStorage.removeItem(prefix + key);
		},
		setItem: (key, value) => {
			localStorage.setItem(prefix + key, value);
		},
	};
}

// Reaching for `localStorage` throws where the getter does: Safari with cookies blocked, a sandboxed iframe
export function readStored(storage: PlayerStorage, key: string): string | undefined {
	try {
		return storage.getItem(key) ?? undefined;
	} catch {
		return undefined;
	}
}

export function removeStored(storage: PlayerStorage, key: string): void {
	try {
		storage.removeItem(key);
	} catch {
		return;
	}
}

export function writeStored(storage: PlayerStorage, key: string, value: string): void {
	try {
		storage.setItem(key, value);
	} catch {
		return;
	}
}
