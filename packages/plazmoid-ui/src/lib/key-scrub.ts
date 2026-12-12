import { onLetGo } from '#lib/let-go.ts';

interface Scrub<Source, From> {
	from: From;
	source: Source;
}

export interface KeyScrub<Source, From> {
	current: () => Scrub<Source, From> | undefined;
	end: () => void;
	lift: (event: KeyboardEvent) => void;
	repeat: (event: KeyboardEvent, source: Source, from: From) => void;
}

export function createKeyScrub<Source, From>(
	ended: (scrub: Scrub<Source, From>) => void,
	signal: AbortSignal,
): KeyScrub<Source, From> {
	let held: (Scrub<Source, From> & { key: string }) | undefined;

	const end = (): void => {
		const scrub = held;
		if (!scrub) return;

		held = undefined;
		ended(scrub);
	};

	signal.addEventListener('abort', end, { once: true });
	onLetGo(signal, end);

	return {
		current: () => held,
		end,
		lift: ({ key }) => {
			// macOS sends no `keyup` for a key let go while Cmd is down
			if (key === 'Meta' || key === held?.key) end();
		},
		repeat: ({ key }, source, from) => {
			if (held?.key === key && held.source === source) return;

			end();
			held = { from, key, source };
		},
	};
}
