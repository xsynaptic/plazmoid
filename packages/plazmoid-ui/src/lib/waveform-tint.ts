import type { BandTable } from '#lib/band-levels.ts';
import type { Milliseconds, PixelsPerSecond, Seconds } from '#lib/units.ts';
import type { TintCell, TintPalette, TintTable } from '#lib/wave-tint.ts';
import type { WaveformPeaks } from '#lib/waveform-buckets.ts';

import { centroidOf, hasBalanceBands, highOverLow } from '#lib/band-levels.ts';
import { clampProportion } from '#lib/math.ts';
import { balanceOf, energyReading, isLevelRange, onsetAt, tintTable } from '#lib/wave-tint.ts';
import { foldRms, pairsIn, peaksFullScale } from '#lib/waveform-buckets.ts';

interface TintSettings {
	/** The onset, from 0 to 1, at which the hue's window stops; 0 lets it run across every hit */
	onsetEdge: number;
	/** How many decibels either side of the median reach an end of the palette */
	sensitivity: number;
	smoothingSeconds: number;
	table: TintTable;
}

export interface ZoomRange {
	max: PixelsPerSecond;
	min: PixelsPerSecond;
	zoom: PixelsPerSecond;
}

interface TintView {
	pixelsPerSecond: number;
	startSeconds: number;
	width: number;
}

export interface TintSources {
	bands: BandTable | undefined;
	peaks: undefined | WaveformPeaks;
}

export interface TintStrip {
	base: Uint8ClampedArray<ArrayBuffer>;
	count: number;
	groupWidth: number;
	peaks: Uint8ClampedArray<ArrayBuffer>;
	x: number;
}

export interface WaveformTint {
	canvas: CanvasRenderingContext2D;
	stripFor: (view: TintView) => TintStrip | undefined;
}

export interface WaveformTintInputs {
	canvas: CanvasRenderingContext2D;
	palette: Pick<TintPalette, 'stops' | 'surfaceLightness'>;
	peaksDepth: number;
	range: ZoomRange;
	tintOnsetEdge: number;
	tintSensitivity: number;
	tintSmoothing: ReadonlyArray<Milliseconds>;
	tintSteps: number;
}

export interface WaveformTinter {
	prepare: (ready: TintReady, inputs: WaveformTintInputs) => undefined | WaveformTint;
}

export interface TintReady {
	cell: TintCell;
	grid: TintGrid;
	isReady: true;
	sources: TintSources;
}

/** `missing` names a reference only when the data it belongs to is present */
export type TintReadiness =
	TintReady | { isReady: false; missing: 'bands.medians' | 'peaks.rmsRange' | undefined };

interface TintGrid {
	unitCount: number;
	unitsPerSecond: number;
}

// A zero end has no log, and a millisecond reaches no frame anyway
const shortestSmoothingMs = 1;

function zoomProgress({ max, min, zoom }: ZoomRange): number {
	if (!(max > min) || !(min > 0)) return 1;

	return clampProportion(Math.log(zoom / min) / Math.log(max / min));
}

export function smoothingAt(
	[wide = 0, close]: ReadonlyArray<Milliseconds>,
	range: ZoomRange,
): Seconds {
	if (close === undefined) return wide / 1000;

	const from = Math.max(shortestSmoothingMs, wide);
	const to = Math.max(shortestSmoothingMs, close);

	return (from * (to / from) ** zoomProgress(range)) / 1000;
}

// Past 1, the most `onsetAt` reads, so at the widest zoom no hit stops the window
const fadedOnsetEdge = 1.05;

export function onsetEdgeAt(
	edge: number,
	smoothing: ReadonlyArray<Milliseconds>,
	range: ZoomRange,
): number {
	if (!(edge > 0) || smoothing.length < 2) return edge;

	return edge + (1 - zoomProgress(range)) * (fadedOnsetEdge - edge);
}

function framesIn(table: BandTable): number {
	return Math.floor(table.levels.length / table.bandCount);
}

function missingReference(
	cell: TintCell,
	{ bands, peaks }: TintSources,
): 'bands.medians' | 'peaks.rmsRange' | undefined {
	if (cell.hue && hasBalanceBands(bands) && !bands.medians) return 'bands.medians';
	if (cell.dynamics === 'energy' && peaks?.rms && !isLevelRange(peaks.rmsRange)) {
		return 'peaks.rmsRange';
	}

	return undefined;
}

function gridOf(cell: TintCell, { bands, peaks }: TintSources): TintGrid | undefined {
	if (cell.hue !== undefined || cell.dynamics === 'onsets') {
		if (!bands || (cell.hue && !hasBalanceBands(bands))) return undefined;

		return { unitCount: framesIn(bands), unitsPerSecond: bands.framesPerSecond };
	}
	if (!peaks) return undefined;

	return { unitCount: pairsIn(peaks), unitsPerSecond: peaks.pairsPerSecond };
}

function drawnCell(cell: TintCell, { peaks }: TintSources): TintCell {
	if (cell.dynamics !== 'energy' || !cell.hue || (peaks?.rms && peaks.pairsPerSecond > 0)) {
		return cell;
	}

	return { hue: cell.hue };
}

export function tintReadiness(asked: TintCell, sources: TintSources): TintReadiness {
	const cell = drawnCell(asked, sources);
	const missing = missingReference(cell, sources);
	if (missing) return { isReady: false, missing };

	const { peaks } = sources;
	if (cell.dynamics === 'energy' && !(peaks?.rms && peaks.pairsPerSecond > 0)) {
		return { isReady: false, missing: undefined };
	}

	const grid = gridOf(cell, sources);

	return grid ? { cell, grid, isReady: true, sources } : { isReady: false, missing: undefined };
}

type FrameSpan = [from: number, to: number];

function prefixSums([from, to]: FrameSpan, readAt: (unit: number) => number): Float64Array {
	const sums = new Float64Array(to - from + 1);

	for (let unit = from; unit < to; unit += 1) {
		sums[unit - from + 1] = (sums[unit - from] ?? 0) + readAt(unit);
	}

	return sums;
}

function meanOver(sums: Float64Array, start: number, [from, to]: FrameSpan): number {
	return ((sums[to - start] ?? 0) - (sums[from - start] ?? 0)) / (to - from);
}

function framesDecibels(table: BandTable): (frame: number, band: number) => number {
	const { bandCount, decibelsOf, levels } = table;

	return (frame, band) => decibelsOf(levels[frame * bandCount + band] ?? 0);
}

function meanOnset(table: BandTable, [from, to]: FrameSpan): number {
	const decibels = framesDecibels(table);
	let total = 0;

	for (let frame = from; frame < to; frame += 1) {
		total += onsetAt(decibels, [frame, table.bandCount]);
	}

	return to > from ? total / (to - from) : 0;
}

function groupEnergy(
	peaks: undefined | WaveformPeaks,
	[fromSeconds, toSeconds]: [number, number],
): number {
	if (!peaks?.rmsRange || !(peaks.pairsPerSecond > 0)) return 0;

	const rms = foldRms(
		peaks,
		Math.floor(fromSeconds * peaks.pairsPerSecond),
		Math.max(
			Math.floor(fromSeconds * peaks.pairsPerSecond) + 1,
			Math.ceil(toSeconds * peaks.pairsPerSecond),
		),
	);

	return energyReading((rms ?? 0) * peaksFullScale(peaks), peaks.rmsRange);
}

function dynamicsOf(
	{ dynamics }: TintCell,
	{ bands, peaks }: TintSources,
	[fromUnit, toUnit, unitsPerSecond]: [number, number, number],
): number {
	if (dynamics === 'onsets') return bands ? meanOnset(bands, [fromUnit, toUnit]) : 0;
	if (dynamics !== 'energy') return 0;

	return groupEnergy(peaks, [fromUnit / unitsPerSecond, toUnit / unitsPerSecond]);
}

function copyColour(
	pixels: Uint8ClampedArray,
	index: number,
	[colours, entry]: [Uint8Array, number],
): void {
	pixels[index * 4] = colours[entry * 3] ?? 0;
	pixels[index * 4 + 1] = colours[entry * 3 + 1] ?? 0;
	pixels[index * 4 + 2] = colours[entry * 3 + 2] ?? 0;
	pixels[index * 4 + 3] = 255;
}

interface GroupSpan {
	first: number;
	last: number;
	perGroup: number;
}

function spanOf(grid: TintGrid, view: TintView): GroupSpan & { groupWidth: number; x: number } {
	const pxPerUnit = view.pixelsPerSecond / grid.unitsPerSecond;
	const perGroup = Math.max(1, Math.round(1 / pxPerUnit));
	const openingUnit = view.startSeconds * grid.unitsPerSecond;
	const groupsTotal = Math.ceil(grid.unitCount / perGroup);
	// A group past each end, so the smoothing at the image's own edges falls outside the window
	const first = Math.max(0, Math.floor(openingUnit / perGroup) - 1);
	const last = Math.min(
		groupsTotal,
		Math.ceil((openingUnit + view.width / pxPerUnit) / perGroup) + 1,
	);

	return {
		first,
		groupWidth: perGroup * pxPerUnit,
		last,
		perGroup,
		x: (first * perGroup - openingUnit) * pxPerUnit,
	};
}

interface FrameWindow {
	around: (fromUnit: number, toUnit: number) => FrameSpan;
	onsets: Float64Array | undefined;
	span: FrameSpan;
}

function onsetSeries(bands: BandTable, [start, end]: FrameSpan): Float64Array {
	const decibels = framesDecibels(bands);
	const onsets = new Float64Array(end - start);

	for (let frame = start; frame < end; frame += 1) {
		onsets[frame - start] = onsetAt(decibels, [frame, bands.bandCount]);
	}

	return onsets;
}

function onsetEdges(
	onsets: Float64Array,
	[start, end]: FrameSpan,
	threshold: number,
): { after: (frame: number) => number; before: (frame: number) => number } {
	const previous = new Int32Array(end - start);
	const next = new Int32Array(end - start);
	let latest = start;
	let coming = end;

	for (const [index, onset] of onsets.entries()) {
		if (index > 0 && onset >= threshold) latest = start + index;
		previous[index] = latest;
	}
	for (let index = onsets.length - 1; index >= 0; index -= 1) {
		next[index] = coming;
		if (index > 0 && previous[index] === start + index) coming = start + index;
	}

	const at = (frame: number): number => Math.min(onsets.length - 1, Math.max(0, frame - start));

	return {
		after: (frame) => next[at(frame)] ?? end,
		before: (frame) => previous[at(frame)] ?? start,
	};
}

// Averaged over a fixed time rather than a fixed number of groups, so a reading looks the same at every zoom
function frameWindow(
	[cell, bands, settings]: [TintCell, BandTable | undefined, TintSettings],
	[span, grid]: [GroupSpan, TintGrid],
): FrameWindow {
	const reach = Math.floor((settings.smoothingSeconds * grid.unitsPerSecond) / 2);
	const start = Math.max(0, span.first * span.perGroup - reach);
	const end = Math.min(grid.unitCount, span.last * span.perGroup + reach);
	const isEdged = settings.onsetEdge > 0 && end > start;
	const onsets =
		bands && cell.hue && (isEdged || cell.dynamics === 'onsets')
			? onsetSeries(bands, [start, end])
			: undefined;
	const edges =
		onsets && isEdged ? onsetEdges(onsets, [start, end], settings.onsetEdge) : undefined;

	return {
		around: (fromUnit, toUnit) => {
			const from = Math.max(start, fromUnit - reach, edges?.before(fromUnit) ?? start);
			const to = Math.min(end, toUnit + reach, edges?.after(toUnit - 1) ?? end);

			return [from, Math.max(from + 1, to)];
		},
		onsets,
		span: [start, end],
	};
}

function balanceReader(
	bands: BandTable | undefined,
	[cell, settings]: [TintCell, TintSettings],
	{ span }: FrameWindow,
): (around: FrameSpan) => number {
	if (!bands || !cell.hue) return () => 0.5;
	if (cell.hue === 'centroid') {
		const sums = prefixSums(span, (frame) => centroidOf(bands, frame, settings.sensitivity));

		return (around) => meanOver(sums, span[0], around);
	}

	const sums = prefixSums(span, (frame) => highOverLow(bands, frame));

	return (around) => balanceOf(meanOver(sums, span[0], around), settings.sensitivity);
}

function windowedEnergy(
	peaks: undefined | WaveformPeaks,
	[{ span }, unitsPerSecond]: [FrameWindow, number],
): (around: FrameSpan) => number {
	if (!peaks?.rms || !peaks.rmsRange || !(peaks.pairsPerSecond > 0)) return () => 0;

	const { rms, rmsRange } = peaks;
	const pairAt = (unit: number): number => (unit / unitsPerSecond) * peaks.pairsPerSecond;
	const first = Math.floor(pairAt(span[0]));
	const last = Math.min(rms.length, pairsIn(peaks), Math.ceil(pairAt(span[1])));
	const sums = prefixSums([first, Math.max(first, last)], (pair) => (rms[pair] ?? 0) ** 2);

	return ([from, to]) => {
		const fromPair = Math.max(first, Math.floor(pairAt(from)));
		const toPair = Math.min(last, Math.max(fromPair + 1, Math.ceil(pairAt(to))));
		if (toPair <= fromPair) return 0;

		return energyReading(Math.sqrt(meanOver(sums, first, [fromPair, toPair])), rmsRange);
	};
}

// With a hue the dynamics only brighten it, so they follow the hue's window; alone they keep each group's own
function dynamicsReader(
	cell: TintCell,
	sources: TintSources,
	[window, unitsPerSecond]: [FrameWindow, number],
): (column: FrameSpan, around: FrameSpan) => number {
	const { peaks } = sources;

	if (!cell.hue) return (column) => dynamicsOf(cell, sources, [...column, unitsPerSecond]);
	if (cell.dynamics === 'energy') {
		const energyOver = windowedEnergy(peaks, [window, unitsPerSecond]);

		return (_column, around) => energyOver(around);
	}
	const { onsets, span } = window;
	if (!onsets || cell.dynamics !== 'onsets') return () => 0;

	const sums = prefixSums(span, (frame) => onsets[frame - span[0]] ?? 0);

	return (_column, around) => meanOver(sums, span[0], around);
}

// Keyed to absolute frames, as buckets are to pairs; keyed to the window, the colours shimmer as it scrolls
function tintStrip(
	{ cell, grid, sources }: TintReady,
	settings: TintSettings,
	view: TintView,
): TintStrip | undefined {
	const { table } = settings;
	if (view.pixelsPerSecond <= 0) return undefined;

	const span = spanOf(grid, view);
	const count = span.last - span.first;
	if (count < 1) return undefined;

	const window = frameWindow([cell, sources.bands, settings], [span, grid]);
	const balanceOver = balanceReader(sources.bands, [cell, settings], window);
	const dynamicsOver = dynamicsReader(cell, sources, [window, grid.unitsPerSecond]);
	const base = new Uint8ClampedArray(count * 4);
	const peaksPixels = new Uint8ClampedArray(count * 4);

	for (let index = 0; index < count; index += 1) {
		const fromUnit = (span.first + index) * span.perGroup;
		const toUnit = Math.min(grid.unitCount, fromUnit + span.perGroup);
		const around = window.around(fromUnit, toUnit);
		const reading = {
			balance: balanceOver(around),
			dynamics: dynamicsOver([fromUnit, toUnit], around),
		};
		const entry = table.indexOf(reading);

		copyColour(base, index, [table.base, entry]);
		copyColour(peaksPixels, index, [table.peaks, entry]);
	}

	return { base, count, groupWidth: span.groupWidth, peaks: peaksPixels, x: span.x };
}

interface CachedTable {
	dynamics: TintCell['dynamics'];
	hue: TintCell['hue'];
	palette: WaveformTintInputs['palette'];
	peaksDepth: number;
	steps: number;
	table: TintTable;
}

function isCachedFor(
	cached: CachedTable | undefined,
	[cell, inputs]: [TintCell, WaveformTintInputs],
): cached is CachedTable {
	return (
		cached?.palette === inputs.palette &&
		cached.hue === cell.hue &&
		cached.dynamics === cell.dynamics &&
		cached.steps === inputs.tintSteps &&
		cached.peaksDepth === inputs.peaksDepth
	);
}

export function createWaveformTinter(): WaveformTinter {
	let cached: CachedTable | undefined;

	const tableFor = (cell: TintCell, inputs: WaveformTintInputs): TintTable => {
		if (isCachedFor(cached, [cell, inputs])) return cached.table;

		const { palette, peaksDepth, tintSteps: steps } = inputs;
		const table = tintTable(cell, { ...palette, peaksDepth, steps });

		cached = { dynamics: cell.dynamics, hue: cell.hue, palette, peaksDepth, steps, table };

		return table;
	};

	return {
		prepare: (ready, inputs) => {
			if (inputs.palette.stops.length === 0) return;

			const { range, tintSmoothing } = inputs;
			const settings: TintSettings = {
				onsetEdge: onsetEdgeAt(inputs.tintOnsetEdge, tintSmoothing, range),
				sensitivity: inputs.tintSensitivity,
				smoothingSeconds: smoothingAt(tintSmoothing, range),
				table: tableFor(ready.cell, inputs),
			};

			return { canvas: inputs.canvas, stripFor: (view) => tintStrip(ready, settings, view) };
		},
	};
}
