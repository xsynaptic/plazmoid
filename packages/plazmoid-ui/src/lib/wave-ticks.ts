import type { Milliseconds, Seconds } from '#lib/units.ts';

export interface TickRequest {
	gapPx: number;
	majorSeconds: Seconds;
	minorSeconds: Seconds;
	pixelsPerSecond: number;
	range: readonly [Seconds, Seconds];
	view?: readonly [Seconds, Seconds];
}

export interface Ticks {
	major: Array<Seconds>;
	minor: Array<Seconds>;
}

const coincidence = 1e-6;

const floorGapPx = 1;

function isShown(interval: Seconds, { gapPx, pixelsPerSecond }: TickRequest): boolean {
	return Number.isFinite(interval) && interval * pixelsPerSecond >= Math.max(floorGapPx, gapPx);
}

function isMultiple(at: Seconds, interval: Seconds): boolean {
	return Math.abs(at / interval - Math.round(at / interval)) < coincidence;
}

function tierTimes(
	interval: Seconds,
	[from, to]: readonly [Seconds, Seconds],
	[low, high]: readonly [Seconds, Seconds],
): Array<Seconds> {
	const last = Math.floor(to / interval + coincidence);
	const slack = interval * coincidence;
	const times: Array<Seconds> = [];

	for (let index = Math.ceil(from / interval - coincidence); index <= last; index += 1) {
		const at = index * interval;

		if (at > low + slack && at < high - slack) times.push(at);
	}

	return times;
}

export function waveTicks(request: TickRequest): Ticks {
	const { majorSeconds, minorSeconds, range } = request;
	const [low, high] = range;
	const [viewFrom, viewTo] = request.view ?? range;
	const span = [Math.max(low, viewFrom), Math.min(high, viewTo)] as const;
	const isMajorShown = isShown(majorSeconds, request);
	const major = isMajorShown ? tierTimes(majorSeconds, span, range) : [];
	const minor = isShown(minorSeconds, request) ? tierTimes(minorSeconds, span, range) : [];

	return {
		major,
		minor: isMajorShown ? minor.filter((at) => !isMultiple(at, majorSeconds)) : minor,
	};
}

type TickEdge = 'bottom' | 'top';

interface TickTokens {
	keywords: { ticks: string };
	lengths: { tickGap: number; tickMajorLength: number; tickMinorLength: number };
	times: {
		tickMajorInterval: ReadonlyArray<Milliseconds>;
		tickMinorInterval: ReadonlyArray<Milliseconds>;
	};
}

interface TickCanvas {
	dpr: number;
	height: number;
	isSnapped: boolean;
	origin: Seconds;
	pixelsPerSecond: number;
	range: readonly [Seconds, Seconds];
	view?: readonly [Seconds, Seconds];
}

interface LaidTier {
	tier: keyof Ticks;
	trace: (target: Pick<Path2D, 'rect'>) => void;
}

const placements: Readonly<Record<string, ReadonlyArray<TickEdge>>> = {
	both: ['top', 'bottom'],
	bottom: ['bottom'],
	top: ['top'],
};

export function layTicks(
	{ keywords, lengths, times }: TickTokens,
	canvas: TickCanvas,
): Array<LaidTier> {
	const edges = placements[keywords.ticks] ?? [];
	if (edges.length === 0) return [];

	const { dpr, height, isSnapped, origin, pixelsPerSecond, range, view } = canvas;
	const line = Math.max(1, Math.round(dpr));
	const reach = line / 2 / pixelsPerSecond;
	const ticks = waveTicks({
		gapPx: lengths.tickGap * dpr,
		majorSeconds: (times.tickMajorInterval[0] ?? 0) / 1000,
		minorSeconds: (times.tickMinorInterval[0] ?? 0) / 1000,
		pixelsPerSecond,
		range,
		...(view ? { view: [view[0] - reach, view[1] + reach] as const } : {}),
	});
	const tiers = [
		{ lengthPx: lengths.tickMinorLength, tier: 'minor' },
		{ lengthPx: lengths.tickMajorLength, tier: 'major' },
	] as const;

	return tiers.flatMap(({ lengthPx, tier }) => {
		const length = Math.min(height, Math.round(lengthPx * dpr));
		const lefts = ticks[tier].map((at) => {
			const left = (at - origin) * pixelsPerSecond - line / 2;

			return isSnapped ? Math.round(left) : left;
		});
		if (length <= 0 || lefts.length === 0) return [];

		const trace = (target: Pick<Path2D, 'rect'>): void => {
			for (const left of lefts) {
				for (const edge of edges) {
					target.rect(left, edge === 'top' ? 0 : height - length, line, length);
				}
			}
		};

		return [{ tier, trace }];
	});
}
