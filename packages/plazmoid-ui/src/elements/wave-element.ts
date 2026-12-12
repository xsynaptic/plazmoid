import type { ValueNotation } from '#elements/value-element.ts';
import type { TintKeyword } from '#elements/wave-tint-slot.ts';
import type { Surface, SurfaceFrame } from '#lib/canvas-surface.ts';
import type { BoxProbe } from '#lib/check-styles.ts';
import type { Point } from '#lib/marker-band.ts';
import type { Seconds } from '#lib/units.ts';

import { PzmValueElement } from '#elements/value-element.ts';
import { awaitWaveTint } from '#elements/wave-tint-slot.ts';
import { bindControlSurface } from '#lib/canvas-surface.ts';
import { formatClock, parseClock } from '#lib/clock.ts';
import { spokenDuration } from '#lib/spoken-duration.ts';

declare global {
	interface HTMLElementEventMap {
		'pzm-marker': Event;
	}
}

export interface WaveMarker {
	// Open to a consumer's own keys, which `renderLabel` draws from
	[key: string]: unknown;
	dimmed?: boolean;
	/** Makes the marker a region */
	end?: Seconds;
	/** Lowercase letters, digits and hyphens; colours the marker through `--pzm-marker-<kind>` */
	kind?: string;
	label?: string;
	start: Seconds;
}

export type WaveKeyword = 'ticks' | TintKeyword;

function markerKey(marker: undefined | WaveMarker): string {
	return marker ? [marker.start, marker.end, marker.kind, marker.label].join('|') : '';
}

export abstract class PzmWaveElement<
	Colour extends string,
	Length extends string = never,
	Numeric extends string = never,
	Time extends string = never,
	ColourList extends string = never,
> extends PzmValueElement {
	static override readonly observedAttributes = [...PzmValueElement.observedAttributes, 'fill'];

	get currentMarker(): undefined | WaveMarker {
		return this.#current ? { ...this.#current } : undefined;
	}

	get fill(): boolean {
		return this.hasAttribute('fill');
	}

	set fill(isFilling: boolean) {
		this.reflect('fill', isFilling);
	}

	get formatClock(): (seconds: Seconds) => string {
		return this.#formatClock;
	}

	set formatClock(format: (seconds: Seconds) => string) {
		this.#formatClock = format;
		this.render();
	}

	get markers(): Array<WaveMarker> {
		return this.#markers.map((marker) => ({ ...marker }));
	}

	set markers(list: Iterable<WaveMarker> | undefined) {
		this.#written = [...(list ?? [])].map((marker) =>
			Number.isFinite(marker.start) ? { ...marker } : undefined,
		);
		this.#markers = this.#written
			.filter((marker) => marker !== undefined)
			.toSorted((first, second) => first.start - second.start);
		this.#inRange = undefined;
		if (!this.isBound()) return;

		this.renderMarkers();
		this.render();
	}

	protected override readonly boxProbe: BoxProbe = {
		property: 'margin-bottom',
		selector: '[popover]',
	};

	protected abstract readonly canvas: HTMLCanvasElement;

	protected abstract readonly colourLists: Record<ColourList, `--_pzm-${string}`>;

	protected abstract readonly colours: Record<Colour, `--_pzm-${string}`>;

	protected abstract readonly keywords: Record<WaveKeyword, `--_pzm-${string}`>;

	protected abstract readonly lengths: Record<Length, `--_pzm-${string}`>;

	protected override readonly notation: ValueNotation = {
		format: (seconds) => this.#formatClock(seconds),
		parse: parseClock,
		speak: (seconds) => spokenDuration(seconds, this.closest<HTMLElement>('[lang]')?.lang),
	};

	protected abstract readonly numbers: Record<Numeric, `--_pzm-${string}`>;

	protected abstract override readonly sheet: string;

	protected abstract readonly sizeProperty: `--_pzm-${string}`;

	protected abstract readonly times: Record<Time, `--_pzm-${string}`>;

	#current: undefined | WaveMarker;

	#formatClock: (seconds: Seconds) => string = formatClock;

	#inRange: undefined | { high: number; list: Array<WaveMarker>; low: number };

	#markers: Array<WaveMarker> = [];

	#surface: Surface | undefined;

	#written: Array<undefined | WaveMarker> = [];

	override attributeChangedCallback(name: string): void {
		super.attributeChangedCallback(name);
		if (name === 'fill') this.#surface?.setFill(this.fill);
	}

	abstract clientXOf(value: Seconds): number;

	override connectedCallback(): void {
		this.upgradeProperties('fill', 'formatClock', 'markers');
		super.connectedCallback();
	}

	/** Copies; none outside the canvas */
	markersFromPoint(clientX: number, clientY: number): Array<WaveMarker> {
		const box = this.canvas.getBoundingClientRect();
		const isInside =
			clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom;
		if (!isInside) return [];

		return this.markersInReach({ x: clientX - box.left, y: clientY - box.top }, box.width).flatMap(
			(index) => {
				const marker = this.markerList()[index];

				return marker ? [{ ...marker }] : [];
			},
		);
	}

	repaint(): void {
		this.renderMarkers();
		this.#surface?.rebuild();
	}

	/** The time at a viewport x, clamped to the bounds and not snapped to the step */
	abstract valueFromPoint(clientX: number, clientY: number): Seconds;

	protected connect(signal: AbortSignal): void {
		const control = this.control;

		awaitWaveTint(this, signal);
		this.renderEmpty();
		this.#surface = bindControlSurface({
			canvas: this.canvas,
			colourLists: this.colourLists,
			colours: this.colours,
			control,
			fill: this.fill,
			keywords: this.keywords,
			lengths: this.lengths,
			numbers: this.numbers,
			paint: (context, frame) => {
				this.paint(context, frame);
			},
			resize: () => {
				this.renderMarkers();
			},
			signal,
			sizeProperty: this.sizeProperty,
			times: this.times,
		});
		this.render();
	}

	protected abstract isEmpty(): boolean;

	protected markerList(): ReadonlyArray<WaveMarker> {
		const [low, high] = this.mapping().bounds;
		if (this.#inRange?.low !== low || this.#inRange.high !== high) {
			const kept = this.#markers.filter(({ start }) => start >= low && start <= high);

			// The wavestrip keeps its marker parts while the array is the same
			this.#inRange = {
				high,
				list: kept.length === this.#markers.length ? this.#markers : kept,
				low,
			};
		}

		return this.#inRange.list;
	}

	protected markerListIndex(writtenIndex: number): number {
		const marker = this.#written[writtenIndex];

		return marker ? this.markerList().indexOf(marker) : -1;
	}

	protected markerProportions(): Array<[number, number]> {
		const mapping = this.mapping();

		return this.markerList().map(({ end, start }) => {
			const at = mapping.proportionOf(start);
			const to = end === undefined ? at : mapping.proportionOf(end);

			return [Math.min(at, to), Math.max(at, to)];
		});
	}

	protected abstract markersInReach(point: Point, widthPx: number): Array<number>;

	protected abstract paint(
		context: CanvasRenderingContext2D,
		frame: SurfaceFrame<Colour, Length, Numeric, Time, WaveKeyword, ColourList>,
	): void;

	protected override proportionsChanged(): void {
		this.renderMarkers();
	}

	protected renderEmpty(): void {
		this.toggleState('empty', this.isEmpty());
	}

	protected abstract renderMarkers(): void;

	protected override scrubChanged(): void {
		this.render();
	}

	protected showCurrentMarker(seconds: number): void {
		const current = this.markerList().findLast((marker) => marker.start <= seconds);
		if (markerKey(current) === markerKey(this.#current)) return;

		this.#current = current;
		this.dispatchEvent(new Event('pzm-marker', { bubbles: true }));
	}

	protected surface(): Surface | undefined {
		return this.#surface;
	}
}
