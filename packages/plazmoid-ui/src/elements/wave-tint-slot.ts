import type { BandLevels, WaveformBands } from '#lib/band-levels.ts';
import type { SurfaceComputed, SurfaceFrame } from '#lib/canvas-surface.ts';
import type { WaveformPeaks } from '#lib/waveform-buckets.ts';
import type { WaveformTint, ZoomRange } from '#lib/waveform-tint.ts';

declare const __DEV__: boolean;

export type TintKeyword = 'tintDynamics' | 'tintHue';

export type StripStateKind = 'buffered' | 'played' | 'scrub' | 'wave';

// The band table copies `medians`, so writing the same object again still has to rebuild it
interface BandsWrite {
	bandsWrite: object;
}

export interface WaveformTintInputs extends BandsWrite {
	bands: undefined | WaveformBands;
	computed: SurfaceComputed<
		'unlitSolid',
		never,
		'peaksDepth' | 'tintOff' | 'tintOnsetEdge' | 'tintSensitivity' | 'tintSteps',
		'tintSmoothing',
		TintKeyword
	>;
	palette: ReadonlyArray<string>;
	peaks: undefined | WaveformPeaks;
	range: ZoomRange;
}

export interface StripTintInputs extends BandsWrite {
	bands: BandLevels | undefined;
	frame: SurfaceFrame<
		'unlitSolid' | StripStateKind,
		'gapRatio' | 'pitch' | 'radiusRatio',
		| 'bufferedTintAmount'
		| 'playedTintAmount'
		| 'scrubTintAmount'
		| 'tintOff'
		| 'tintSensitivity'
		| 'tintSteps'
		| 'waveTintAmount',
		never,
		TintKeyword
	>;
	palette: ReadonlyArray<string>;
	peaks: ArrayLike<number> | undefined;
	peaksRange: readonly [number, number] | undefined;
}

export interface StripTint {
	draw: (context: CanvasRenderingContext2D, kind: StripStateKind) => boolean;
}

export interface WaveTint {
	waveform: (localName: string) => (inputs: WaveformTintInputs) => undefined | WaveformTint;
	wavestrip: (localName: string) => (inputs: StripTintInputs) => StripTint | undefined;
}

const slot: { tint?: WaveTint } = {};

const waiting = new Set<{ repaint: () => void }>();

const warnedTags = new Set<string>();

export function installWaveTint(tint: WaveTint): void {
	if (slot.tint) return;

	slot.tint = tint;
	for (const element of waiting) element.repaint();
	waiting.clear();
}

export function installedWaveTint(): undefined | WaveTint {
	return slot.tint;
}

export function awaitWaveTint(element: { repaint: () => void }, signal: AbortSignal): void {
	if (slot.tint) return;

	waiting.add(element);
	signal.addEventListener(
		'abort',
		() => {
			waiting.delete(element);
		},
		{ once: true },
	);
}

export function warnUntinted(localName: string, keywords: Record<TintKeyword, string>): void {
	if (!__DEV__ || slot.tint || warnedTags.has(localName)) return;

	const isAsked = [keywords.tintHue, keywords.tintDynamics].some(
		(keyword) => keyword !== '' && keyword !== 'none',
	);
	if (!isAsked) return;

	warnedTags.add(localName);
	console.warn(
		`<${localName}> draws two-tone until @xsynaptic/plazmoid-ui/define/wave-tint is imported`,
	);
}
