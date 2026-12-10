import type { View } from '#lib/frame-timeline.ts';
import type { WaveformPeaks } from '#lib/waveform-buckets.ts';
import type { EnvelopeCache, EnvelopeRequest, PlacedEnvelope } from '#lib/waveform-envelope.ts';
import type { TintStrip, WaveformTint } from '#lib/waveform-tint.ts';

import { isKind } from '#lib/marker-band.ts';
import { clamp } from '#lib/math.ts';
import { layTicks } from '#lib/wave-ticks.ts';

type Colour = keyof typeof waveformColours;

type Keyword = keyof typeof waveformKeywords;

type Length = keyof typeof waveformLengths;

type Numeric = keyof typeof waveformNumbers;

type Time = keyof typeof waveformTimes;

interface Scene extends View {
	colours: Record<Colour, string>;
	keywords: Record<Keyword, string>;
	lengths: Record<Length, number>;
	numbers: Record<Numeric, number>;
	times: Record<Time, ReadonlyArray<number>>;
}

type MarkerLine = Readonly<{ dimmed?: boolean; kind?: string; start: number }>;

export interface AdjacentDrawn {
	envelopes: EnvelopeCache;
	markers: ReadonlyArray<MarkerLine>;
	offset: number;
	peaks: undefined | WaveformPeaks;
	span: [number, number];
	tint: undefined | WaveformTint;
}

interface ZoneColours {
	base: string;
	peaks: string;
}

interface Drawn {
	adjacent: ReadonlyArray<AdjacentDrawn>;
	envelopes: EnvelopeCache;
	kindColours: ReadonlyMap<string, string>;
	markers: ReadonlyArray<MarkerLine>;
	peaks: undefined | WaveformPeaks;
	range: [number, number];
	tint: undefined | WaveformTint;
}

export const waveformColours = {
	adjacentBase: '--_pzm-waveform-adjacent-base',
	adjacentPeaks: '--_pzm-waveform-adjacent-peaks',
	base: '--_pzm-waveform-base',
	ends: '--_pzm-waveform-ends',
	grid: '--_pzm-waveform-grid',
	marker: '--_pzm-waveform-marker',
	peaks: '--_pzm-waveform-peaks',
	placeholder: '--_pzm-waveform-placeholder',
	shade: '--_pzm-waveform-shade',
	shadeClear: '--_pzm-waveform-shade-clear',
	tickMajor: '--_pzm-waveform-tick-major',
	tickMinor: '--_pzm-waveform-tick-minor',
} as const;

export const waveformKeywords = { ticks: '--_pzm-waveform-ticks' } as const;

export const waveformLengths = {
	tickGap: '--_pzm-waveform-tick-gap',
	tickMajorLength: '--_pzm-waveform-tick-major-length',
	tickMinorLength: '--_pzm-waveform-tick-minor-length',
} as const;

export const waveformNumbers = {
	adjacentOpacity: '--_pzm-waveform-adjacent-opacity',
	edgeShade: '--_pzm-waveform-edge-shade',
	outlineCurve: '--_pzm-waveform-outline-curve',
	peaksDepth: '--_pzm-waveform-peaks-depth',
	tintHardness: '--_pzm-waveform-tint-hardness',
	tintOff: '--_pzm-waveform-tint-off',
	tintOnsetEdge: '--_pzm-waveform-tint-onset-edge',
	tintSensitivity: '--_pzm-waveform-tint-sensitivity',
	tintSteps: '--_pzm-waveform-tint-steps',
} as const;

export const waveformTimes = {
	peaksSpread: '--_pzm-waveform-peaks-spread',
	tickMajorInterval: '--_pzm-waveform-tick-major-interval',
	tickMinorInterval: '--_pzm-waveform-tick-minor-interval',
	tintSmoothing: '--_pzm-waveform-tint-smoothing',
} as const;

const hatchPitchPx = 8;
const placeholderWavelengthPx = 48;
const placeholderAmplitude = 0.2;

function paintHatch(
	context: CanvasRenderingContext2D,
	scene: Scene,
	[from, to]: [number, number],
): void {
	if (to <= from) return;

	const { dpr, height } = scene;
	const pitch = Math.max(2, Math.round(hatchPitchPx * dpr));
	const offset = scene.startSeconds * scene.pixelsPerSecond;

	context.save();
	context.beginPath();
	context.rect(from, 0, to - from, height);
	context.clip();
	context.beginPath();
	for (let x = Math.floor((from - height + offset) / pitch) * pitch - offset; x < to; x += pitch) {
		context.moveTo(x, height);
		context.lineTo(x + height, 0);
	}
	context.lineWidth = Math.max(1, Math.round(dpr));
	context.strokeStyle = scene.colours.ends;
	context.stroke();
	context.restore();
}

function paintPlaceholders(
	context: CanvasRenderingContext2D,
	scene: Scene,
	pending: ReadonlyArray<[number, number]>,
): void {
	if (pending.length === 0) return;

	const { dpr, height, pixelsPerSecond, startSeconds } = scene;
	const wavelength = placeholderWavelengthPx * dpr;
	const center = height / 2;
	const origin = startSeconds * pixelsPerSecond;
	const waveY = (x: number): number =>
		center -
		Math.sin(((x + origin) / wavelength + scene.phase) * 2 * Math.PI) *
			center *
			placeholderAmplitude;

	context.beginPath();
	for (const [from, to] of pending) {
		const opening = (from - startSeconds) * pixelsPerSecond;
		const closing = (to - startSeconds) * pixelsPerSecond;

		context.moveTo(opening, waveY(opening));
		for (let x = opening + dpr; x < closing; x += dpr) context.lineTo(x, waveY(x));
		context.lineTo(closing, waveY(closing));
	}
	context.lineWidth = Math.max(1, Math.round(dpr));
	context.strokeStyle = scene.colours.placeholder;
	context.stroke();
}

// The engine blends only between neighbouring texels, so more copies of a colour leave less of its group blended
export function stripRepeat(hardness: number, groupWidth: number): number {
	if (!(hardness > 0) || hardness >= 1) return 1;

	return Math.max(1, Math.min(Math.floor(groupWidth), Math.round(1 / (1 - hardness))));
}

function repeatedPixels(
	pixels: Uint8ClampedArray<ArrayBuffer>,
	[count, repeat]: [number, number],
): Uint8ClampedArray<ArrayBuffer> {
	if (repeat === 1) return pixels;

	const repeated = new Uint8ClampedArray(count * repeat * 4);

	for (let index = 0; index < count; index += 1) {
		const colour = pixels.subarray(index * 4, index * 4 + 4);

		for (let copy = 0; copy < repeat; copy += 1) repeated.set(colour, (index * repeat + copy) * 4);
	}

	return repeated;
}

function drawStrip(
	context: CanvasRenderingContext2D,
	scene: Scene & { originX: number },
	[strip, placed, pixels]: [CanvasRenderingContext2D, TintStrip, Uint8ClampedArray<ArrayBuffer>],
): void {
	const { canvas } = strip;
	const { count, groupWidth } = placed;
	const x = placed.x + scene.originX;
	const hardness = scene.numbers.tintHardness;
	const repeat = stripRepeat(hardness, groupWidth);
	const width = count * repeat;

	if (canvas.width < width) canvas.width = width;
	strip.putImageData(new ImageData(repeatedPixels(pixels, [count, repeat]), width, 1), 0, 0);
	context.imageSmoothingEnabled = hardness < 1;
	context.drawImage(canvas, 0, 0, width, 1, x, 0, count * groupWidth, scene.height);
	context.imageSmoothingEnabled = true;
}

// Painting each zone over the last is cheaper on the GPU than cutting out the peaks zone with an even-odd ring
function paintZones(
	context: CanvasRenderingContext2D,
	scene: Scene & { originX: number },
	[tint, { body, shiftPx, wave }, zones]: [undefined | WaveformTint, PlacedEnvelope, ZoneColours],
): void {
	const placed = tint?.stripFor(scene);
	const shift = scene.originX + shiftPx;

	context.setTransform(1, 0, 0, 1, shift, 0);
	context.fillStyle = body ? zones.peaks : zones.base;
	context.fill(wave);
	// The flat envelope is the mask: from here only the pixels it covers take colour
	context.globalCompositeOperation = 'source-atop';
	if (body && !placed) {
		context.fillStyle = zones.base;
		context.fill(body);
	}
	context.resetTransform();
	if (!tint || !placed) return;
	if (!body) {
		drawStrip(context, scene, [tint.canvas, placed, placed.base]);
		return;
	}

	drawStrip(context, scene, [tint.canvas, placed, placed.peaks]);
	context.save();
	context.setTransform(1, 0, 0, 1, shift, 0);
	context.clip(body);
	context.resetTransform();
	drawStrip(context, scene, [tint.canvas, placed, placed.base]);
	context.restore();
}

function paintEdgeShade(context: CanvasRenderingContext2D, scene: Scene): void {
	const { shade, shadeClear } = scene.colours;
	const gradient = context.createLinearGradient(0, 0, 0, scene.height);

	gradient.addColorStop(0, shade);
	gradient.addColorStop(0.5, shadeClear);
	gradient.addColorStop(1, shade);
	context.globalAlpha = scene.numbers.edgeShade;
	context.fillStyle = gradient;
	context.fillRect(0, 0, scene.width, scene.height);
}

function envelopeRequest(scene: Scene, startSeconds: number, width: number): EnvelopeRequest {
	return {
		height: scene.height,
		isCurved: scene.numbers.outlineCurve > 0,
		pixelsPerSecond: scene.pixelsPerSecond,
		spreadMs: scene.times.peaksSpread[0] ?? 0,
		startSeconds,
		width,
		windowWidth: scene.width,
	};
}

function paintWave(context: CanvasRenderingContext2D, scene: Scene, drawn: Drawn): void {
	const shape = drawn.envelopes.place(
		drawn.peaks,
		envelopeRequest(scene, scene.startSeconds, scene.width),
	);
	if (!shape) return;

	paintZones(context, { ...scene, originX: 0 }, [drawn.tint, shape, scene.colours]);
	if (scene.numbers.edgeShade > 0) paintEdgeShade(context, scene);
	context.globalAlpha = 1;
}

function paintTicks(
	context: CanvasRenderingContext2D,
	scene: Scene,
	range: [number, number],
): void {
	const { colours, pixelsPerSecond, startSeconds } = scene;
	const laid = layTicks(scene, {
		dpr: scene.dpr,
		height: scene.height,
		isSnapped: false,
		origin: startSeconds,
		pixelsPerSecond,
		range,
		view: [startSeconds, startSeconds + scene.width / pixelsPerSecond],
	});

	context.globalCompositeOperation = 'source-over';
	for (const { tier, trace } of laid) {
		context.beginPath();
		trace(context);
		context.fillStyle = tier === 'major' ? colours.tickMajor : colours.tickMinor;
		context.fill();
	}
}

function clipTo(
	context: CanvasRenderingContext2D,
	scene: Scene,
	[from, to]: [number, number],
): void {
	context.beginPath();
	context.rect(from, 0, to - from, scene.height);
	context.clip();
}

// Painted opaque then faded once, so the opacity never stacks where body meets peaks
function paintAdjacent(
	context: CanvasRenderingContext2D,
	scene: Scene,
	[adjacent, inView]: [AdjacentDrawn, (seconds: number) => number],
): void {
	const [from, to] = [inView(adjacent.span[0]), inView(adjacent.span[1])];
	if (to <= from) return;

	const view = {
		...scene,
		originX: from,
		startSeconds: scene.startSeconds - adjacent.offset + from / scene.pixelsPerSecond,
		width: to - from,
	};
	const shape = adjacent.envelopes.place(
		adjacent.peaks,
		envelopeRequest(scene, view.startSeconds, view.width),
	);
	if (!shape) return;

	const { adjacentBase, adjacentPeaks } = scene.colours;

	context.save();
	clipTo(context, scene, [from, to]);
	paintZones(context, view, [adjacent.tint, shape, { base: adjacentBase, peaks: adjacentPeaks }]);
	context.globalCompositeOperation = 'destination-in';
	context.globalAlpha = scene.numbers.adjacentOpacity;
	context.fillRect(from, 0, to - from, scene.height);
	context.restore();
}

function paintMarkers(
	context: CanvasRenderingContext2D,
	scene: Scene,
	[markers, kindColours, offset]: [ReadonlyArray<MarkerLine>, ReadonlyMap<string, string>, number],
): void {
	const line = Math.max(1, Math.round(scene.dpr));

	for (const { dimmed, kind, start } of markers) {
		const x = (start + offset - scene.startSeconds) * scene.pixelsPerSecond;

		context.fillStyle = (isKind(kind) ? kindColours.get(kind) : undefined) ?? scene.colours.marker;
		context.globalAlpha = dimmed === true ? 0.5 : 1;
		context.fillRect(x - line / 2, 0, line, scene.height);
	}
	context.globalAlpha = 1;
}

// Laid under the wave, so the nearest is painted first
function paintUnder(
	context: CanvasRenderingContext2D,
	scene: Scene,
	[from, to]: [number, number],
): void {
	const { height, width } = scene;
	const line = Math.max(1, Math.round(scene.dpr));

	context.globalCompositeOperation = 'destination-over';
	paintPlaceholders(context, scene, [...scene.pending, ...scene.adjacentPending]);
	context.fillStyle = scene.colours.grid;
	if (to > from) context.fillRect(from, Math.round((height - line) / 2), to - from, line);
	paintHatch(context, scene, [0, from]);
	paintHatch(context, scene, [to, width]);
	context.globalCompositeOperation = 'source-over';
}

export function paintWaveform(context: CanvasRenderingContext2D, scene: Scene, drawn: Drawn): void {
	const { dpr, height, pixelsPerSecond, startSeconds, width } = scene;
	const x = (seconds: number): number => (seconds - startSeconds) * pixelsPerSecond;
	const line = Math.max(1, Math.round(dpr));
	const inView = (at: number): number => clamp(at, 0, width);
	const [opening, closing] = [x(drawn.range[0]), x(drawn.range[1])];
	const [first, last] = [
		Math.min(opening, ...drawn.adjacent.map(({ span }) => x(span[0]))),
		Math.max(closing, ...drawn.adjacent.map(({ span }) => x(span[1]))),
	];
	const edges = new Set([closing, first, last, opening]);

	context.clearRect(0, 0, width, height);
	context.save();
	clipTo(context, scene, [inView(opening), inView(closing)]);
	paintWave(context, scene, drawn);
	paintTicks(context, scene, drawn.range);
	context.restore();
	for (const adjacent of drawn.adjacent) {
		paintAdjacent(context, scene, [adjacent, (seconds) => inView(x(seconds))]);
	}
	paintUnder(context, scene, [inView(first), inView(last)]);
	// Scrolling lines sit at fractional x; rounding them judders
	context.fillStyle = scene.colours.ends;
	for (const edge of edges) context.fillRect(edge - line / 2, 0, line, height);
	paintMarkers(context, scene, [drawn.markers, drawn.kindColours, 0]);
	for (const { markers, offset } of drawn.adjacent) {
		paintMarkers(context, scene, [markers, drawn.kindColours, offset]);
	}
}
