import type { DragTravel } from '#elements/value-drag.ts';
import type { BoxProbe } from '#lib/check-styles.ts';
import type { TimeRegions } from '#lib/time-regions.ts';

import { requireChild, template } from '#element/render.ts';
import { createModulation } from '#elements/modulation.ts';
import { bindScale, isScaleChild } from '#elements/scale.ts';
import { PzmValueElement } from '#elements/value-element.ts';
import { clampProportion } from '#lib/math.ts';
import { scrubRegions } from '#lib/scrub.ts';
import { sortedRegions } from '#lib/time-regions.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-slider': PzmSlider;
	}
}

interface SliderTravel extends DragTravel {
	startPx: number;
}

function grooveStop(proportion: number): string {
	if (proportion <= 0) return '0%';
	if (proportion >= 1) return '100%';

	return `calc(${String(proportion)} * var(--_pzm-slider-travel) + var(--_pzm-slider-groove-end))`;
}

const renderSlider = template(
	/* HTML */ `
		<div class="pzm-slider" role="slider" tabindex="0">
			<div class="pzm-slider-scale" aria-hidden="true"></div>
			<div class="pzm-slider-notches"></div>
			<div class="pzm-slider-groove"></div>
			<div class="pzm-slider-modulation"></div>
			<div class="pzm-slider-cap"></div>
			<div class="pzm-slider-readout" popover="manual">
				<span></span>
				<input
					autocomplete="off"
					class="pzm-slider-entry"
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

export class PzmSlider extends PzmValueElement {
	static override readonly observedAttributes = [
		...PzmValueElement.observedAttributes,
		'modulation',
		'orientation',
		'scrub',
		'spring',
	];

	/** Loaded spans, in the slider's own values */
	// fallow-ignore-next-line code-duplication -- one accessor pair per property
	get buffered(): Array<[number, number]> {
		return this.#buffered.map(([start, end]) => [start, end]);
	}

	set buffered(regions: TimeRegions | undefined) {
		this.#buffered = sortedRegions(regions);
		this.render();
	}

	get groovePress(): 'jump' | 'none' {
		return this.getAttribute('groove-press') === 'none' ? 'none' : 'jump';
	}

	set groovePress(gesture: 'jump' | 'none' | undefined) {
		this.reflect('groove-press', gesture);
	}

	/** How far a modulation source can push the value, in value units; signed */
	get modulation(): number {
		return this.numberAttribute('modulation', 0);
	}

	set modulation(amount: number | undefined) {
		this.reflect('modulation', amount);
	}

	/** Where the value is right now with modulation applied; a property only, cheap to write every frame, fires nothing */
	get modulationValue(): number | undefined {
		return this.#modulation.value();
	}

	set modulationValue(value: null | number | undefined) {
		this.#modulation.write(value, this.isBound() ? this.mapping() : undefined);
	}

	get orientation(): 'horizontal' | 'vertical' {
		return this.getAttribute('orientation') === 'vertical' ? 'vertical' : 'horizontal';
	}

	set orientation(direction: 'horizontal' | 'vertical' | undefined) {
		this.reflect('orientation', direction);
	}

	get scrub(): boolean {
		return this.hasAttribute('scrub');
	}

	set scrub(isScrubbing: boolean) {
		this.reflect('scrub', isScrubbing);
	}

	get spring(): boolean {
		return this.hasAttribute('spring');
	}

	set spring(isSpring: boolean) {
		this.reflect('spring', isSpring);
	}

	protected override readonly boxProbe: BoxProbe = {
		property: 'margin-bottom',
		selector: '[popover]',
	};

	protected override readonly control = renderSlider();

	protected override readonly sheet = 'slider.css';

	#buffered: Array<[number, number]> = [];

	readonly #modulation = createModulation(this.control, 'slider', (isModulated) => {
		this.toggleState('modulated', isModulated);
	});

	override connectedCallback(): void {
		this.upgradeProperties(
			'buffered',
			'groovePress',
			'modulationValue',
			'modulation',
			'orientation',
			'scrub',
			'spring',
		);
		super.connectedCallback();
	}

	protected connect(signal: AbortSignal): void {
		const slider = this.control;
		const cap = requireChild(slider, '.pzm-slider-cap', HTMLDivElement);

		bindScale(
			this,
			{ control: slider, marks: requireChild(slider, '.pzm-slider-scale', HTMLDivElement) },
			signal,
		);
		slider.addEventListener(
			'transitionend',
			(event) => {
				if (event.propertyName === '--_pzm-slider-value') this.toggleState('springing', false);
			},
			{ signal },
		);
		this.bindHover(slider, signal, {
			canShow: () => this.scrub && this.orientation === 'horizontal',
			place: () => {
				this.#placeReadout(slider);
			},
			valueAt: (event) => {
				const travel = this.#travel(slider, cap);
				const at = clampProportion((travel.position(event) - travel.startPx) / travel.travelPx);
				const mapping = this.mapping();

				return mapping.snap(mapping.valueAt(at));
			},
		});
		this.render();
		this.bindGestures(signal, (event) => {
			const travel = this.#travel(slider, cap);
			if (event.target instanceof Node && cap.contains(event.target)) return travel;

			if (this.groovePress === 'none') return;

			const at = (travel.position(event) - travel.startPx) / travel.travelPx;

			return { ...travel, jump: this.mapping().valueAt(at) };
		});
	}

	protected override controlOrientation(): 'horizontal' | 'vertical' {
		return this.orientation;
	}

	protected draw(): void {
		this.control.toggleAttribute('data-vertical', this.orientation === 'vertical');
		this.#modulation.draw({
			mapping: this.mapping(),
			modulation: this.modulation,
			origin: this.originValue(),
			value: this.value,
		});
		this.#renderBuffered(this.control);
		this.#renderScrub(this.control);
		this.#placeReadout(this.control);
	}

	protected override scrubChanged(): void {
		if (this.scrub) this.render();
	}

	protected override scrubsKeyRepeat(): boolean {
		return this.scrub;
	}

	protected override springTarget(): number | undefined {
		return this.spring ? this.originValue() : undefined;
	}

	protected override usesChild(child: Node): boolean {
		return isScaleChild(child);
	}

	#placeReadout(slider: HTMLElement): void {
		if (!this.scrub) {
			slider.style.removeProperty('--_pzm-slider-readout-value');
			return;
		}

		slider.style.setProperty(
			'--_pzm-slider-readout-value',
			String(this.mapping().proportionOf(this.readoutValue())),
		);
	}

	#renderBuffered(slider: HTMLElement): void {
		const buffered = this.#buffered;

		if (buffered.length === 0) {
			slider.style.removeProperty('--_pzm-slider-buffered-regions');
			return;
		}

		const { proportionOf } = this.mapping();
		const stops = buffered.flatMap(([start, end]) => {
			const from = grooveStop(proportionOf(Math.min(start, end)));
			const to = grooveStop(proportionOf(Math.max(start, end)));

			return [
				`transparent ${from}`,
				`var(--_pzm-slider-buffered) ${from} ${to}`,
				`transparent ${to}`,
			];
		});

		slider.style.setProperty(
			'--_pzm-slider-buffered-regions',
			`linear-gradient(var(--_pzm-slider-toward), ${stops.join(', ')})`,
		);
	}

	#renderScrub(slider: HTMLElement): void {
		const { style } = slider;
		const state = this.scrubState();
		const { played, scrub } = scrubRegions(state, this.value, this.mapping());

		if (this.scrub && state.from !== undefined) {
			style.setProperty('--_pzm-slider-played', String(played));
		} else style.removeProperty('--_pzm-slider-played');

		if (scrub === undefined || !this.scrub) {
			style.removeProperty('--_pzm-slider-scrub-region');
			return;
		}

		const from = grooveStop(Math.min(played, scrub));
		const to = grooveStop(Math.max(played, scrub));

		style.setProperty(
			'--_pzm-slider-scrub-region',
			`linear-gradient(var(--_pzm-slider-toward), transparent ${from}, var(--_pzm-slider-scrub) ${from} ${to}, transparent ${to})`,
		);
	}

	#travel(slider: HTMLElement, cap: HTMLElement): SliderTravel {
		const box = slider.getBoundingClientRect();
		const capBox = cap.getBoundingClientRect();

		return this.orientation === 'vertical'
			? {
					position: (event) => -event.clientY,
					startPx: capBox.height / 2 - box.bottom,
					travelPx: Math.max(1, box.height - capBox.height),
				}
			: {
					position: (event) => event.clientX,
					startPx: box.left + capBox.width / 2,
					travelPx: Math.max(1, box.width - capBox.width),
				};
	}
}
