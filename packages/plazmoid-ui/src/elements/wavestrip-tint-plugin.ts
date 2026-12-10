import type { StripStateKind, StripTint, StripTintInputs } from '#elements/wave-tint-slot.ts';
import type { BandLevels, LevelTable } from '#lib/band-levels.ts';
import type { Oklch } from '#lib/oklch.ts';

import { levelTable } from '#lib/band-levels.ts';
import { blendOklch, oklchOf, rgbOf } from '#lib/oklch.ts';
import { createReadyTint, paintedChannels } from '#lib/ready-tint.ts';
import { barLayout } from '#lib/strip-scene.ts';
import { stripTintReadiness, stripTints } from '#lib/strip-tint.ts';

type Computed = StripTintInputs['frame']['computed'];

const stateKinds = ['wave', 'buffered', 'played', 'scrub'] as const;

const amountOf = {
	buffered: 'bufferedTintAmount',
	played: 'playedTintAmount',
	scrub: 'scrubTintAmount',
	wave: 'waveTintAmount',
} as const satisfies Record<StripStateKind, keyof Computed['numbers']>;

function stateImage(
	state: Oklch | undefined,
	tints: ReadonlyArray<Oklch>,
	amount: number,
): ImageData | undefined {
	if (!state || tints.length === 0 || !(amount > 0)) return undefined;

	const pixels = new Uint8ClampedArray(tints.length * 4);

	for (const [bar, tint] of tints.entries()) {
		const [red, green, blue] = rgbOf(blendOklch(state, tint, amount));

		pixels.set([red, green, blue, 255], bar * 4);
	}

	return new ImageData(pixels, tints.length, 1);
}

function drawnStates(
	strip: CanvasRenderingContext2D,
	[images, count, pitch]: [Partial<Record<StripStateKind, ImageData>>, number, number],
): StripTint {
	return {
		draw: (context, kind) => {
			const image = images[kind];
			if (!image) return false;

			if (strip.canvas.width < count) strip.canvas.width = count;
			strip.putImageData(image, 0, 0);
			context.imageSmoothingEnabled = false;
			context.drawImage(strip.canvas, 0, 0, count, 1, 0, 0, count * pitch, context.canvas.height);
			context.imageSmoothingEnabled = true;

			return true;
		},
	};
}

export function wavestripTint(
	localName: string,
): (inputs: StripTintInputs) => StripTint | undefined {
	const readyTint = createReadyTint(localName);
	const stateColours = new Map<StripStateKind, { key: string; read: Oklch | undefined }>();
	let kept: undefined | { key: string; tint: StripTint };
	let levels: undefined | { table: LevelTable | undefined; write: object };

	const tableFor = (bands: BandLevels | undefined, write: object): LevelTable | undefined => {
		if (levels?.write !== write) levels = { table: levelTable(bands), write };

		return levels.table;
	};

	// Without a theme a state colour is translucent, so it is read as painted over the solid unlit surface
	const stateColour = (
		strip: CanvasRenderingContext2D,
		[kind, colours]: [StripStateKind, Computed['colours']],
	): Oklch | undefined => {
		const key = `${colours.unlitSolid}|${colours[kind]}`;
		const cached = stateColours.get(kind);
		if (cached?.key === key) return cached.read;

		const channels = paintedChannels(strip, colours.unlitSolid, colours[kind]);
		const read = channels && oklchOf(channels);

		stateColours.set(kind, { key, read });

		return read;
	};

	return ({ bands, bandsWrite, frame, palette, peaks, peaksRange }) => {
		const { computed, isDirty, isRebuilt, size } = frame;
		const tint = readyTint(
			[computed, palette],
			(cell) => stripTintReadiness(cell, { bands: tableFor(bands, bandsWrite), peaks, peaksRange }),
			{ 'bands.medians': bands, peaksRange: peaks },
		);
		if (!tint) return;

		const { numbers: read } = computed;
		const { count, pitch } = barLayout(size, computed.lengths);
		const key = [
			count,
			read.tintSteps,
			read.tintSensitivity,
			...stateKinds.map((kind) => `${computed.colours[kind]}=${String(read[amountOf[kind]])}`),
		].join('|');
		if (!isDirty && !isRebuilt && kept?.key === key) return kept.tint;

		const tints = stripTints(tint.ready, [
			{ peaksDepth: 0, steps: read.tintSteps, stops: tint.palette.stops, surfaceLightness: 0 },
			read.tintSensitivity,
			count,
		]);
		const images: Partial<Record<StripStateKind, ImageData>> = {};

		for (const kind of stateKinds) {
			const image = stateImage(
				stateColour(tint.canvas, [kind, computed.colours]),
				tints,
				read[amountOf[kind]],
			);

			if (image) images[kind] = image;
		}
		kept = { key, tint: drawnStates(tint.canvas, [images, count, pitch]) };

		return kept.tint;
	};
}
