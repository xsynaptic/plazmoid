import type { TintKeyword } from '#elements/wave-tint-slot.ts';
import type { SurfaceComputed } from '#lib/canvas-surface.ts';
import type { Rgb } from '#lib/oklch.ts';
import type { TintCell, TintPalette } from '#lib/wave-tint.ts';

import { oklchOf } from '#lib/oklch.ts';
import { parseTintDynamics, parseTintHue, tintCellOf } from '#lib/wave-tint.ts';

declare const __DEV__: boolean;

type ReadPalette = Pick<TintPalette, 'stops' | 'surfaceLightness'>;

interface ReadyTint<Ready> {
	canvas: CanvasRenderingContext2D;
	palette: ReadPalette;
	ready: Ready;
}

// Painting a pixel is the only reliable way to turn any CSS colour syntax into channels
export function paintedChannels(
	strip: CanvasRenderingContext2D,
	...colours: Array<string>
): Rgb | undefined {
	strip.clearRect(0, 0, 1, 1);
	for (const colour of colours) {
		strip.fillStyle = colour;
		strip.fillRect(0, 0, 1, 1);
	}

	const [red = 0, green = 0, blue = 0, alpha = 0] = strip.getImageData(0, 0, 1, 1).data;

	return alpha === 0 ? undefined : [red, green, blue];
}

function readPalette(
	strip: CanvasRenderingContext2D,
	[stops, unlitSolid]: [ReadonlyArray<string>, string],
): ReadPalette {
	strip.canvas.height = 1;

	const surface = paintedChannels(strip, unlitSolid);

	return {
		stops: stops.flatMap((colour) => {
			const channels = paintedChannels(strip, colour);

			return channels ? [oklchOf(channels)] : [];
		}),
		surfaceLightness: surface ? oklchOf(surface).lightness : 0,
	};
}

// The waveform keys its lookup table to the palette object, so it stays the same while the colours hold
function createPaletteReader() {
	let canvas: CanvasRenderingContext2D | undefined;
	let kept: undefined | { key: string; palette: ReadPalette };

	return (
		read: [ReadonlyArray<string>, string],
	): undefined | { canvas: CanvasRenderingContext2D; palette: ReadPalette } => {
		canvas =
			canvas ??
			document.createElement('canvas').getContext('2d', { willReadFrequently: true }) ??
			undefined;
		if (!canvas) return undefined;

		const key = read.flat().join('|');

		if (kept?.key !== key) kept = { key, palette: readPalette(canvas, read) };

		return { canvas, palette: kept.palette };
	};
}

export function createReadyTint(localName: string) {
	const paletteFor = createPaletteReader();
	const warned = new WeakSet<object>();

	const warn = (missing: string, source: object | undefined): void => {
		if (!source || warned.has(source)) return;

		warned.add(source);
		console.warn(`<${localName}> draws untinted until \`${missing}\` is set`);
	};

	return function readyTint<Ready extends { isReady: true }, Missing extends string>(
		[computed, palette]: [
			SurfaceComputed<'unlitSolid', never, 'tintOff', never, TintKeyword>,
			ReadonlyArray<string>,
		],
		readinessOf: (cell: TintCell) => Ready | { isReady: false; missing: Missing | undefined },
		sourceOf: Record<Missing, object | undefined>,
	): ReadyTint<Ready> | undefined {
		if (computed.numbers.tintOff > 0) return undefined;

		const { keywords } = computed;
		const cell = tintCellOf(
			parseTintHue(keywords.tintHue),
			parseTintDynamics(keywords.tintDynamics),
		);
		if (!cell) return undefined;

		const readiness = readinessOf(cell);
		if (!readiness.isReady) {
			if (__DEV__ && readiness.missing) warn(readiness.missing, sourceOf[readiness.missing]);

			return undefined;
		}

		const read = paletteFor([palette, computed.colours.unlitSolid]);

		return read && { ...read, ready: readiness };
	};
}
