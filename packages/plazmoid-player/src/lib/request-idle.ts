// Safari has no `requestIdleCallback`
export function requestIdle(callback: () => void): () => void {
	if (typeof requestIdleCallback === 'function') {
		const handle = requestIdleCallback(callback);

		return () => {
			cancelIdleCallback(handle);
		};
	}

	const handle = setTimeout(callback, 200);

	return () => {
		clearTimeout(handle);
	};
}
