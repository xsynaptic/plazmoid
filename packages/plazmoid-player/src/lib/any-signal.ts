// Composed by listeners, since `AbortSignal.any` postdates the build target in Safari
export function anySignal(signals: ReadonlyArray<AbortSignal>): AbortSignal {
	const any = new AbortController();

	const abort = (): void => {
		any.abort();
	};

	for (const signal of signals) {
		if (signal.aborted) {
			abort();
			break;
		}

		signal.addEventListener('abort', abort, { once: true, signal: any.signal });
	}

	return any.signal;
}
