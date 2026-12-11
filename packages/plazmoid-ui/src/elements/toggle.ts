import type { BoxProbe } from '#lib/check-styles.ts';
import type { ToggleTravel } from '#lib/toggle-travel.ts';

import { placeChildren, requireChild, template } from '#element/render.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { PzmPositionGroupElement } from '#elements/position-group.ts';
import { isUnder } from '#elements/radio-group.ts';
import { dragThresholdPx } from '#lib/drag-step.ts';
import { bindDrag } from '#lib/pointer-drag.ts';
import { enabledEnds } from '#lib/positions.ts';
import { positionAt, travelFrom } from '#lib/toggle-travel.ts';

declare const __DEV__: boolean;

declare global {
	interface HTMLElementTagNameMap {
		'pzm-toggle': PzmToggle;
	}
}

const renderToggle = template(
	/* HTML */ `
		<div class="pzm-toggle">
			<span aria-hidden="true" class="pzm-toggle-well"></span>
			<span aria-hidden="true" class="pzm-toggle-cap"></span>
		</div>
	`,
	HTMLDivElement,
);

const renderPosition = template(
	/* HTML */ `
		<button class="pzm-toggle-position" role="radio" type="button">
			<span class="pzm-toggle-legend"></span>
		</button>
	`,
	HTMLButtonElement,
);

const renderBare = template(
	/* HTML */ `<button class="pzm-toggle-position" role="switch" type="button"></button>`,
	HTMLButtonElement,
);

const pressTolerance = 2;

interface CapDrag {
	hasMoved: boolean;
	isHolding: boolean;
	isPress: boolean;
	marked: HTMLButtonElement;
	position: number;
	start: number;
	thresholdPx: number;
	travel: ToggleTravel;
}

export class PzmToggle extends PzmPositionGroupElement {
	static override readonly observedAttributes = [
		...PzmPositionGroupElement.observedAttributes,
		'data-pzm-lit',
		'legends',
	];

	protected readonly bare = renderBare();

	protected override readonly boxProbe: BoxProbe = {
		property: 'margin-top',
		ratio: '--_pzm-toggle-gap-ratio',
		selector: '.pzm-toggle-cap',
	};

	protected override readonly control = renderToggle();

	protected readonly defaultOrientation = 'horizontal';

	protected override readonly sheet = 'toggle.css';

	readonly #cap = requireChild(this.control, '.pzm-toggle-cap', HTMLSpanElement);

	#draggedTo: number | undefined;

	#hasWarnedOfLegends = false;

	readonly #well = requireChild(this.control, '.pzm-toggle-well', HTMLSpanElement);

	// Every press is the toggle's own, so the base's slide-off never starts
	protected override claimPress(): boolean {
		return true;
	}

	protected override connect(signal: AbortSignal): void {
		super.connect(signal);
		this.bare.addEventListener(
			'click',
			(event) => {
				// A pointer's press is taken on its release, before the click it sends
				if (event instanceof PointerEvent && event.pointerType !== '') return;

				this.setChecked(!this.checked);
			},
			{ signal },
		);
		this.#bindCap(signal);
	}

	protected override isMirrored(child: Node): boolean {
		return super.isMirrored(child) || child === this.#fixedLegend();
	}

	protected override placeCopies(copies: Array<Node>): void {
		const positions = copies.filter((copy) => super.isMirrored(copy));

		placeChildren(
			this.#cap,
			copies.filter((copy) => !positions.includes(copy)),
		);
		super.placeCopies(positions);
	}

	protected override render(): void {
		if (!this.isBound()) return;

		if (__DEV__) this.#checkLegends();
		this.control.style.setProperty('--_pzm-toggle-count', String(this.positions().length));
		this.#placeCap(this.#draggedTo ?? this.#restingAt());
		super.render();
		this.#renderLit();
		writeAttribute(
			this.control,
			'data-legends',
			this.isBare() ? undefined : (this.getAttribute('legends') ?? undefined),
		);
		for (const [index, option] of this.options().entries()) {
			option.style.setProperty('--_pzm-toggle-index', String(index));
		}
	}

	protected renderOption(): HTMLButtonElement {
		return renderPosition();
	}

	#bindCap(signal: AbortSignal): void {
		bindDrag<CapDrag>(
			this.control,
			{
				grab: (event) => this.#grab(event),
				lift: (drag, event) => {
					if (!drag.isPress || drag.isHolding || this.isDisabled()) return;
					if (!isUnder(this.control, event.clientX, event.clientY)) return;

					this.#press(drag.position);
				},
				move: (drag, event) => {
					// A held finger wobbles, and a drag back across halfway would let go
					if (drag.isHolding || this.isDisabled()) return;
					const pointer = this.along(event);
					const moved = Math.abs(pointer - drag.start);
					if (!drag.hasMoved && moved < drag.thresholdPx) return;

					drag.hasMoved = true;
					this.toggleState('dragging', true);
					if (moved >= pressTolerance * drag.thresholdPx) drag.isPress = false;
					if (this.#slideTo(positionAt(drag.travel, pointer), event.pointerId))
						drag.isPress = false;
				},
				release: (drag) => {
					delete drag.marked.dataset.pzmActive;
					this.#draggedTo = undefined;
					this.toggleState('dragging', false);
					this.render();
				},
			},
			signal,
		);
	}

	#checkLegends(): void {
		if (!__DEV__ || this.#hasWarnedOfLegends) return;

		const count = this.options().length;
		if (count <= 3 || this.getAttribute('legends') !== 'outside') return;

		this.#hasWarnedOfLegends = true;
		console.warn(
			`<pzm-toggle> lays out legends="outside" for two or three positions, and this one has ${String(count)}`,
		);
	}

	#fixedLegend(): Element | undefined {
		return [...this.children].find((child) => child !== this.control && !super.isMirrored(child));
	}

	#grab(event: PointerEvent): CapDrag | undefined {
		const position = this.pressedIndex(event.target);
		if (this.isDisabled() || position < 0) return undefined;

		const isOnCap = isUnder(this.#cap, event.clientX, event.clientY);
		const travel = this.#travel(event, isOnCap);
		if (!travel || (!isOnCap && this.isOptionDisabled(position))) return undefined;

		const marked = this.options()[position] ?? this.bare;

		marked.toggleAttribute('data-pzm-active', true);

		return {
			hasMoved: false,
			isHolding: this.#holdFrom(position, event.pointerId),
			isPress: true,
			marked,
			position,
			start: this.along(event),
			thresholdPx: dragThresholdPx(event.pointerType),
			travel,
		};
	}

	#holdFrom(position: number, pointerId: number): boolean {
		const target = this.pressTarget(position);
		if (!this.isMomentary(target) || this.isOptionDisabled(target)) return false;

		this.hold(target, pointerId);

		return true;
	}

	#placeCap(at: number): void {
		this.control.style.setProperty('--_pzm-toggle-at', String(at));
	}

	#press(position: number): void {
		const target = this.pressTarget(position);
		if (this.isOptionDisabled(target)) return;

		this.select(target);
		this.refocusAt(target);
	}

	#renderLit(): void {
		const control = this.control;
		const isBare = this.isBare();
		const source = isBare
			? this
			: control.querySelector<HTMLElement | SVGElement>(
					':scope > [aria-checked="true"] [data-pzm-lit]',
				);
		const word = source?.dataset.pzmLit;

		writeAttribute(control, 'data-lit', word);
		control.toggleAttribute('data-checked', isBare && this.checked);
		control.toggleAttribute('data-on', word !== undefined && (!isBare || this.checked));
	}

	#restingAt(): number {
		return Math.max(0, this.checkedIndex());
	}

	#slideTo(at: number, pointerId: number): boolean {
		const crossed = Math.round(at);

		this.#draggedTo = at;
		this.#placeCap(at);
		if (this.isChecked(crossed)) return false;

		this.releaseHold();
		if (this.isOptionDisabled(crossed) || this.isChecked(crossed)) return false;

		if (this.isMomentary(crossed)) this.hold(crossed, pointerId);
		else this.select(crossed);
		this.refocusAt(crossed);

		return true;
	}

	#travel(event: PointerEvent, isOnCap: boolean): ToggleTravel | undefined {
		const [first, last] = enabledEnds(this.positions());
		if (first < 0) return undefined;

		const box = this.#well.getBoundingClientRect();
		const [start, length, thickness] =
			this.orientation === 'vertical'
				? [box.top, box.height, box.width]
				: [box.left, box.width, box.height];

		return travelFrom({
			at: this.#restingAt(),
			count: this.positions().length,
			first,
			isOnCap,
			last,
			pointer: this.along(event),
			well: { length, start, thickness },
		});
	}
}
