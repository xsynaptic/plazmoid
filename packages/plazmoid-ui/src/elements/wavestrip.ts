import type { ReadoutOptions } from '#elements/readout.ts';
import type { DragTravel, LineTravel } from '#elements/value-drag.ts';
import type { WaveKeyword, WaveMarker } from '#elements/wave-element.ts';
import type { StripTint, WaveTint } from '#elements/wave-tint-slot.ts';
import type { BandLevels } from '#lib/band-levels.ts';
import type { SurfaceFrame } from '#lib/canvas-surface.ts';
import type { Point } from '#lib/marker-band.ts';
import type { PressOwner } from '#lib/press-arbiter.ts';
import type { StripRegions } from '#lib/strip-scene.ts';
import type { TimeRegions } from '#lib/time-regions.ts';
import type { Seconds } from '#lib/units.ts';

import { requireChild, template } from '#element/render.ts';
import { RegionLayer } from '#elements/region-layer.ts';
import { PzmValueEvent } from '#elements/value-event.ts';
import { PzmWaveElement } from '#elements/wave-element.ts';
import { installedWaveTint, warnUntinted } from '#elements/wave-tint-slot.ts';
import { outsideCancelZone } from '#lib/cancel-zone.ts';
import { queueLayout } from '#lib/layout-batch.ts';
import { createMarkerBand } from '#lib/marker-band.ts';
import { clamp, clampProportion } from '#lib/math.ts';
import { scrubRegions } from '#lib/scrub.ts';
import { stripBars, stripGroove, stripRegions } from '#lib/strip-scene.ts';
import { sortedRegions } from '#lib/time-regions.ts';
import { layTicks } from '#lib/wave-ticks.ts';

declare const __DEV__: boolean;

declare global {
	interface HTMLElementTagNameMap {
		'pzm-wavestrip': PzmWavestrip;
	}
}

type Colour = keyof typeof colours;

type Length = keyof typeof lengths;

type Numeric = keyof typeof numbers;

type Time = keyof typeof times;

type StripFrame = SurfaceFrame<Colour, Length, Numeric, Time, WaveKeyword, 'tintPalette'>;

interface StripShapes {
	bars: Path2D | undefined;
	ticks: Array<{ colour: 'tickMajor' | 'tickMinor'; path: Path2D }>;
}

interface StripTravel extends DragTravel {
	startPx: number;
	topPx: number;
}

interface StripPress {
	event: PointerEvent;
	marker: Seconds | undefined;
	travel: StripTravel;
}

export type MarkerRender = (marker: WaveMarker, element: HTMLElement) => void;

export interface StripReadout {
	marker: undefined | WaveMarker;
	seconds: Seconds;
}

export type ReadoutRender = (shown: StripReadout, element: HTMLElement) => void;

const colours = {
	buffered: '--_pzm-wavestrip-buffered',
	played: '--_pzm-wavestrip-played',
	scrub: '--_pzm-wavestrip-scrub',
	tickMajor: '--_pzm-wavestrip-tick-major',
	tickMinor: '--_pzm-wavestrip-tick-minor',
	unlitSolid: '--_pzm-wavestrip-unlit-solid',
	wave: '--_pzm-wavestrip-wave',
} as const;

const keywords = {
	ticks: '--_pzm-wavestrip-ticks',
	tintDynamics: '--_pzm-wavestrip-tint-dynamics',
	tintHue: '--_pzm-wavestrip-tint-hue',
} as const;

const numbers = {
	bufferedTintAmount: '--_pzm-wavestrip-buffered-tint-amount',
	playedTintAmount: '--_pzm-wavestrip-played-tint-amount',
	scrubTintAmount: '--_pzm-wavestrip-scrub-tint-amount',
	tintOff: '--_pzm-wavestrip-tint-off',
	tintSensitivity: '--_pzm-wavestrip-tint-sensitivity',
	tintSteps: '--_pzm-wavestrip-tint-steps',
	waveTintAmount: '--_pzm-wavestrip-tint-amount',
} as const satisfies Record<string, `--_pzm-${string}`>;

const lengths = {
	gapRatio: '--_pzm-wavestrip-bar-gap-ratio',
	grooveRatio: '--_pzm-wavestrip-groove-ratio',
	grooveSize: '--_pzm-wavestrip-groove-size',
	markerStep: '--_pzm-marker-step',
	pitch: '--_pzm-wavestrip-bar-pitch',
	radiusRatio: '--_pzm-wavestrip-bar-radius-ratio',
	tickGap: '--_pzm-wavestrip-tick-gap',
	tickMajorLength: '--_pzm-wavestrip-tick-major-length',
	tickMinorLength: '--_pzm-wavestrip-tick-minor-length',
} as const;

const times = {
	tickMajorInterval: '--_pzm-wavestrip-tick-major-interval',
	tickMinorInterval: '--_pzm-wavestrip-tick-minor-interval',
} as const;

const renderWavestrip = template(
	/* HTML */ `
		<div class="pzm-wavestrip">
			<canvas class="pzm-wavestrip-canvas" role="slider" tabindex="0"></canvas>
			<div class="pzm-wavestrip-markers" aria-hidden="true"></div>
			<div class="pzm-wavestrip-regions"></div>
			<div class="pzm-wavestrip-readout" popover="manual">
				<span></span>
				<input
					autocomplete="off"
					class="pzm-wavestrip-entry"
					enterkeyhint="done"
					hidden
					spellcheck="false"
					type="text"
				/>
			</div>
		</div>
	`,
	HTMLDivElement,
);

export class PzmWavestrip extends PzmWaveElement<Colour, Length, Numeric, Time, 'tintPalette'> {
	static override readonly observedAttributes = [
		...PzmWaveElement.observedAttributes,
		'readout-placement',
	];

	/** One row per slice of the whole track, in any number of slices, stretched to fit the bars as `peaks` is */
	get bands(): BandLevels | undefined {
		return this.#bands;
	}

	set bands(bands: BandLevels | undefined) {
		this.#bands = bands;
		this.#bandsWrite = {};
		this.surface()?.invalidate();
	}

	/** Loaded spans, in seconds */
	// fallow-ignore-next-line code-duplication -- one accessor pair per property
	get buffered(): Array<[number, number]> {
		return this.#buffered.map(([start, end]) => [start, end]);
	}

	set buffered(regions: TimeRegions | undefined) {
		this.#buffered = sortedRegions(regions);
		this.render();
	}

	get cancellable(): boolean {
		return this.hasAttribute('cancellable');
	}

	set cancellable(isCancellable: boolean) {
		this.reflect('cancellable', isCancellable);
	}

	/** Words a region's `aria-valuetext`; unset, a region speaks its start as the strip speaks a time */
	get formatSpokenRegion(): ((start: Seconds, end: Seconds) => string) | undefined {
		return this.#formatSpokenRegion;
	}

	set formatSpokenRegion(format: ((start: Seconds, end: Seconds) => string) | undefined) {
		this.#formatSpokenRegion = format;
		this.#regions?.render();
	}

	/** One amplitude from 0 to 1 per slice of the whole track, any length; resampled to the bars and never normalised */
	get peaks(): ArrayLike<number> | undefined {
		return this.#peaks;
	}

	set peaks(peaks: ArrayLike<number> | undefined) {
		this.#peaks = peaks;
		this.renderEmpty();
		this.surface()?.invalidate();
	}

	/** The track's quiet and loud slices in the units of `peaks`, read as linear amplitude: the 10th and 95th percentiles of the slices above -60 dBFS */
	get peaksRange(): readonly [quiet: number, loud: number] | undefined {
		return this.#peaksRange;
	}

	set peaksRange(range: readonly [quiet: number, loud: number] | undefined) {
		this.#peaksRange = range && [range[0], range[1]];
		this.surface()?.invalidate();
	}

	/** A time a release will seek to, drawn as a scrub's edge; a hold or a hover of the strip's own is drawn instead */
	get preview(): Seconds | undefined {
		return this.#preview;
	}

	set preview(seconds: null | Seconds | undefined) {
		this.#preview = Number.isFinite(seconds) ? (seconds ?? undefined) : undefined;
		this.render();
	}

	get readoutPlacement(): 'above' | 'lane' {
		return this.getAttribute('readout-placement') === 'lane' ? 'lane' : 'above';
	}

	set readoutPlacement(placement: 'above' | 'lane' | undefined) {
		this.reflect('readout-placement', placement);
	}

	/** Runs once per point marker on each `markers` or `renderMarker` write; the element lasts until the next */
	get renderMarker(): MarkerRender | undefined {
		return this.#renderMarker;
	}

	set renderMarker(render: MarkerRender | undefined) {
		this.#renderMarker = render;
		this.#drawMarker =
			render &&
			((marker, element) => {
				render({ ...marker }, element);
			});
		if (this.isBound()) this.renderMarkers();
	}

	/** The element is kept between calls, so build its content once; without text in it no readout shows */
	get renderReadout(): ReadoutRender | undefined {
		return this.#renderReadout;
	}

	set renderReadout(render: ReadoutRender | undefined) {
		if (render === this.#renderReadout) return;

		this.#renderReadout = render;
		requireChild(this.#bubble, 'span', HTMLElement).replaceChildren();
		if (this.isBound()) this.drawReadout();
	}

	protected override readonly control = renderWavestrip();

	protected readonly canvas = requireChild(
		this.control,
		'.pzm-wavestrip-canvas',
		HTMLCanvasElement,
	);

	protected readonly colourLists = { tintPalette: '--_pzm-wavestrip-tint-palette' } as const;

	protected readonly colours = colours;

	protected readonly keywords = keywords;

	protected readonly lengths = lengths;

	protected readonly numbers = numbers;

	protected override readonly sheet = 'wavestrip.css';

	protected readonly sizeProperty = '--_pzm-wavestrip-size';

	protected readonly times = times;

	#bands: BandLevels | undefined;

	#bandsWrite = {};

	readonly #bubble = requireChild(this.control, '.pzm-wavestrip-readout', HTMLDivElement);

	#buffered: Array<[number, number]> = [];

	#drawMarker: MarkerRender | undefined;

	#formatSpokenRegion: ((start: Seconds, end: Seconds) => string) | undefined;

	#laidMarkerStep: number | undefined;

	readonly #markerBand = createMarkerBand<WaveMarker>(
		requireChild(this.control, '.pzm-wavestrip-markers', HTMLDivElement),
	);

	#paintedKey = '';

	#peaks: ArrayLike<number> | undefined;

	#peaksRange: readonly [number, number] | undefined;

	#press: StripPress | undefined;

	#preview: Seconds | undefined;

	#regions: RegionLayer | undefined;

	#renderMarker: MarkerRender | undefined;

	#renderReadout: ReadoutRender | undefined;

	#shapes: StripShapes | undefined;

	#tinter: ReturnType<WaveTint['wavestrip']> | undefined;

	/** Viewport x of a time, clamped to the strip */
	clientXOf(value: Seconds): number {
		const { startPx, travelPx } = this.#travel();

		return startPx + this.mapping().proportionOf(value) * travelPx;
	}

	override connectedCallback(): void {
		this.upgradeProperties(
			'buffered',
			'cancellable',
			'bands',
			'formatSpokenRegion',
			'peaks',
			'peaksRange',
			'preview',
			'readoutPlacement',
			'renderMarker',
			'renderReadout',
		);
		super.connectedCallback();
	}

	valueFromPoint(clientX: number, _clientY: number): Seconds {
		const { startPx, travelPx } = this.#travel();
		const mapping = this.mapping();

		return clamp(
			mapping.valueAt(clampProportion((clientX - startPx) / travelPx)),
			...mapping.bounds,
		);
	}

	protected override connect(signal: AbortSignal): void {
		const { control } = this;

		this.#regions = new RegionLayer(
			{
				element: this,
				isDisabled: () => this.isDisabled(),
				keyTarget: (key, from) => this.keyTarget(key, from),
				layer: requireChild(control, '.pzm-wavestrip-regions', HTMLDivElement),
				mapping: () => this.mapping(),
				outside: () => this.#outside(),
				pressAt: (event) => this.#pressAt(event),
				presses: () => this.presses(),
				seek: (event) => {
					if (this.input(this.valueFromPoint(event.clientX, event.clientY), 'tap')) {
						this.dispatchEvent(new PzmValueEvent('change', 'tap'));
					}
				},
				speak: ({ end, start }) =>
					this.#formatSpokenRegion?.(start, end) ??
					this.spokenText(start) ??
					this.notation.format(start),
			},
			signal,
		);
		super.connect(signal);
		this.bindHover(control, signal, {
			changed: () => {
				if (this.#preview !== undefined) this.render();
			},
			valueAt: (event) =>
				this.#markerStartAt(event, this.#travel()) ??
				this.mapping().snap(this.valueFromPoint(event.clientX, event.clientY)),
		});
		this.bindGestures(signal, (event) => this.#grab(event));
	}

	protected draw(): void {
		const surface = this.surface();

		this.#regions?.follow();
		this.showCurrentMarker(this.scrubState().played);
		if (surface && this.#stripRegions(surface.size.width).key !== this.#paintedKey) {
			surface.requestFrame();
		}
	}

	protected override focusTarget(): HTMLElement {
		return this.canvas;
	}

	protected isEmpty(): boolean {
		return !this.#peaks || this.#peaks.length === 0;
	}

	/** The first point marker is the one a press there snaps to */
	protected markersInReach(point: Point, widthPx: number): Array<number> {
		const regions = this.markerProportions().flatMap(([from, to], index) => {
			const isRegion = this.markerList()[index]?.end !== undefined;

			return isRegion && point.x >= from * widthPx && point.x <= to * widthPx ? [index] : [];
		});

		return [...this.#markerBand.inReach(point, widthPx), ...regions];
	}

	protected paint(context: CanvasRenderingContext2D, frame: StripFrame): void {
		const { computed, size } = frame;
		const strip = this.#stripRegions(size.width);
		const { bars, ticks } = this.#shapesFor(frame);

		this.#followMarkerStep(computed.lengths.markerStep);
		this.#paintedKey = strip.key;
		context.clearRect(0, 0, size.width, size.height);
		if (bars) this.#paintBars(context, frame, [bars, strip]);
		for (const { colour, path } of ticks) {
			context.fillStyle = computed.colours[colour];
			context.fill(path);
		}
	}

	protected override pressOwners(): Array<PressOwner<unknown>> {
		return this.#regions ? [this.#regions.owner] : [];
	}

	protected override proportionsChanged(): void {
		super.proportionsChanged();
		this.surface()?.invalidate();
	}

	protected override readoutOptions(): ReadoutOptions {
		return {
			corner: () => {
				const { startPx, topPx } = this.#travel();

				return { x: startPx, y: topPx };
			},
			drawing: () => {
				const render = this.#renderReadout;
				if (!render) return;

				const seconds = this.readoutValue();
				const marker = this.markerList()[this.markerIndexAt(seconds)];

				return {
					of: [render, seconds, this.markerList()],
					write: (element) => {
						render({ marker: marker && { ...marker }, seconds }, element);
					},
				};
			},
			place: () => this.#placeReadout(),
		};
	}

	protected override renderMarkers(): void {
		queueLayout(this, () => {
			const pass = this.#markerBand.layout(
				this.markerList(),
				this.markerProportions(),
				this.#drawMarker,
			);

			return {
				...pass,
				measure: () => {
					const place = pass.measure();

					return () => {
						place();
						if (this.readoutShown.isOpen) this.drawReadout();
					};
				},
			};
		});
	}

	protected override scrubsKeyRepeat(): boolean {
		return true;
	}

	protected override usesChild(child: Node): boolean {
		return child instanceof Element && child.localName === 'pzm-region';
	}

	#barsPath({ computed, size }: StripFrame): Path2D | undefined {
		const peaks = this.#peaks;
		const groove = stripGroove(size, computed.lengths);
		const drawn = groove ? [groove] : [];
		const bars = peaks && peaks.length > 0 ? stripBars(peaks, size, computed.lengths) : drawn;
		if (bars.length === 0) return undefined;

		const path = new Path2D();

		for (const { height, radius, width, x, y } of bars) {
			path.roundRect(x, y, width, height, radius);
		}

		return path;
	}

	#followMarkerStep(step: number): void {
		const laid = this.#laidMarkerStep;

		this.#laidMarkerStep = step;
		if (laid !== undefined && laid !== step) this.renderMarkers();
	}

	#grab(event: PointerEvent): LineTravel {
		const { marker, travel } = this.#pressAt(event);
		const outside = this.#outside();

		return {
			fromProportion: clampProportion((event.clientX - travel.startPx) / travel.travelPx),
			jump: marker ?? this.valueFromPoint(event.clientX, event.clientY),
			...(outside ? { outside } : {}),
			position: travel.position,
			travelPx: travel.travelPx,
		};
	}

	#isReadoutAbove(): boolean {
		return (
			this.readoutPlacement === 'above' || this.pointerType === 'touch' || this.hasState('editing')
		);
	}

	#markerStartAt(
		{ clientX, clientY }: PointerEvent,
		{ startPx, topPx, travelPx }: { startPx: number; topPx: number; travelPx: number },
	): number | undefined {
		const [index] = this.#markerBand.inReach(
			{ x: clientX - startPx, y: clientY - topPx },
			travelPx,
		);

		return index === undefined ? undefined : this.markerList()[index]?.start;
	}

	#measureTravel(): StripTravel {
		const box = this.canvas.getBoundingClientRect();

		return {
			position: (event: PointerEvent) => event.clientX,
			startPx: box.left,
			topPx: box.top,
			travelPx: Math.max(1, box.width),
		};
	}

	#outside(): ((event: PointerEvent) => boolean) | undefined {
		if (!this.cancellable) return undefined;

		return outsideCancelZone(this.control, '--_pzm-wavestrip-cancel-zone');
	}

	#paintBars(
		context: CanvasRenderingContext2D,
		frame: StripFrame,
		[bars, strip]: [Path2D, StripRegions],
	): void {
		const { computed, size } = frame;
		const tint = this.#tint(frame);

		context.fillStyle = computed.colours.wave;
		context.fill(bars);
		// The bars act as a mask, so from here on only the pixels they cover take colour
		context.globalCompositeOperation = 'source-atop';
		tint?.draw(context, 'wave');
		for (const { from, kind, to } of strip.regions) {
			context.save();
			context.beginPath();
			context.rect(from, 0, to - from, size.height);
			context.clip();
			if (tint?.draw(context, kind) !== true) {
				context.fillStyle = computed.colours[kind];
				context.fill(bars);
			}
			context.restore();
		}
		context.globalCompositeOperation = 'source-over';
	}

	#placeReadout(): { isAbove: boolean } {
		const seconds = this.readoutValue();
		const isAbove = this.#isReadoutAbove();

		this.control.style.setProperty(
			'--_pzm-wavestrip-readout-at',
			String(this.mapping().proportionOf(seconds)),
		);
		this.#bubble.dataset.pzmPlacement = isAbove ? 'above' : 'lane';
		if (!isAbove) {
			const lane = this.#markerBand.laneOf(this.markerIndexAt(seconds)) ?? 0;

			this.#bubble.style.setProperty('--_pzm-wavestrip-readout-lane', String(lane));
		}

		return { isAbove };
	}

	#pressAt(event: PointerEvent): StripPress {
		if (this.#press?.event === event) return this.#press;

		const travel = this.#measureTravel();
		const press = { event, marker: this.#markerStartAt(event, travel), travel };

		this.#press = press;

		return press;
	}

	#shapesFor(frame: StripFrame): StripShapes {
		if (!frame.isDirty && this.#shapes) return this.#shapes;

		this.#shapes = { bars: this.#barsPath(frame), ticks: this.#tickPaths(frame) };

		return this.#shapes;
	}

	#stripRegions(width: number): StripRegions {
		const mapping = this.mapping();
		const { proportionOf } = mapping;
		const state = this.scrubState();
		const isOwn = state.from !== undefined || this.hoverValue !== undefined;
		const preview = isOwn || this.#preview === undefined ? undefined : proportionOf(this.#preview);
		const { played, scrub = preview } = scrubRegions(state, this.value, mapping);

		return stripRegions(
			{
				buffered: this.#buffered.map(([start, end]) => [proportionOf(start), proportionOf(end)]),
				played,
				...(scrub === undefined ? {} : { scrub }),
			},
			width,
		);
	}

	#tickPaths({ computed, size }: StripFrame): StripShapes['ticks'] {
		const [low, high] = this.mapping().bounds;
		const laid = layTicks(computed, {
			dpr: size.dpr,
			height: size.height,
			isSnapped: true,
			origin: low,
			pixelsPerSecond: size.width / (high - low),
			range: [low, high],
		});

		return laid.map(({ tier, trace }) => {
			const path = new Path2D();

			trace(path);

			return { colour: tier === 'major' ? 'tickMajor' : 'tickMinor', path };
		});
	}

	#tint(frame: StripFrame): StripTint | undefined {
		this.#tinter = this.#tinter ?? installedWaveTint()?.wavestrip(this.localName);
		if (!this.#tinter) {
			if (__DEV__) warnUntinted(this.localName, frame.computed.keywords);

			return undefined;
		}

		return this.#tinter({
			bands: this.#bands,
			bandsWrite: this.#bandsWrite,
			frame,
			palette: frame.computed.colourLists.tintPalette,
			peaks: this.#peaks,
			peaksRange: this.#peaksRange,
		});
	}

	// Measured at the press and kept through the drag, since the strip writes before `input` and a read there forces a restyle
	// The pointer is captured for the drag, so the canvas cannot move under it
	#travel(): StripTravel {
		if (this.#press && this.hasState('dragging')) return this.#press.travel;

		return this.#measureTravel();
	}
}
