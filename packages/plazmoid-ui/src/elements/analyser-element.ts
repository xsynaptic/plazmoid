import type { Surface, SurfaceFrame } from '#lib/canvas-surface.ts';
import type { Decibels } from '#lib/units.ts';

import { PzmElement } from '#elements/pzm-element.ts';
import { bindControlSurface } from '#lib/canvas-surface.ts';

export abstract class PzmAnalyserElement<
	Colour extends string,
	Numeric extends string = never,
> extends PzmElement {
	static override readonly observedAttributes = [
		...PzmElement.observedAttributes,
		'fill',
		'max',
		'min',
	];

	get analyser(): AnalyserNode | undefined {
		return this.#analyser;
	}

	set analyser(node: AnalyserNode | null | undefined) {
		this.#analyser = node ?? undefined;
		this.#surface?.requestFrame();
	}

	// fallow-ignore-next-line code-duplication -- one accessor pair per reflected attribute
	get fill(): boolean {
		return this.hasAttribute('fill');
	}

	set fill(isFilling: boolean) {
		this.reflect('fill', isFilling);
	}

	// fallow-ignore-next-line code-duplication -- one accessor pair per reflected attribute
	get max(): Decibels {
		return this.numberAttribute('max', 0);
	}

	set max(decibels: number | undefined) {
		this.reflect('max', decibels);
	}

	get min(): Decibels {
		return this.numberAttribute('min', -90);
	}

	set min(decibels: number | undefined) {
		this.reflect('min', decibels);
	}

	protected abstract readonly canvas: HTMLCanvasElement;

	protected abstract readonly colours: Record<Colour, `--_pzm-${string}`>;

	protected abstract override readonly control: HTMLElement;

	protected abstract readonly numbers: Record<Numeric, `--_pzm-${string}`>;

	protected abstract override readonly sheet: string;

	protected abstract readonly sizeProperty: `--_pzm-${string}`;

	#analyser: AnalyserNode | undefined;

	#buffer = new Float32Array(0);

	#surface: Surface | undefined;

	attributeChangedCallback(name: string): void {
		if (name === 'fill') this.#surface?.setFill(this.fill);
		this.#surface?.invalidate();
	}

	override connectedCallback(): void {
		this.upgradeProperties('analyser', 'fill', 'max', 'min');
		super.connectedCallback();
	}

	/** One level per bin, as `AnalyserNode.getFloatFrequencyData` fills it */
	push(decibels: Float32Array): void {
		this.receive(decibels);
		this.#surface?.requestFrame();
	}

	repaint(): void {
		this.#surface?.rebuild();
	}

	protected connect(signal: AbortSignal): void {
		const control = this.control;

		this.keepControl(signal);
		this.#surface = bindControlSurface({
			canvas: this.canvas,
			colours: this.colours,
			control,
			fill: this.fill,
			numbers: this.numbers,
			paint: (context, frame) => {
				this.#paint(context, frame);
			},
			signal,
			sizeProperty: this.sizeProperty,
		});
	}

	protected abstract paint(
		context: CanvasRenderingContext2D,
		frame: SurfaceFrame<Colour, never, Numeric>,
	): void;

	protected abstract pull(analyser: AnalyserNode, buffer: Float32Array<ArrayBuffer>): void;

	protected abstract receive(frame: Float32Array): void;

	protected surface(): Surface | undefined {
		return this.#surface;
	}

	// The node never signals that sound came back, so every paint pulls
	#paint(context: CanvasRenderingContext2D, frame: SurfaceFrame<Colour, never, Numeric>): void {
		const analyser = this.isDisabled() ? undefined : this.#analyser;

		if (analyser) {
			if (this.#buffer.length !== analyser.frequencyBinCount) {
				this.#buffer = new Float32Array(analyser.frequencyBinCount);
			}
			this.pull(analyser, this.#buffer);
			this.receive(this.#buffer);
		}
		this.paint(context, frame);
		if (analyser) this.#surface?.requestFrame();
	}
}
