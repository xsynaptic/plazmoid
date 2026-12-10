import type { BoxProbe } from '#lib/check-styles.ts';

import { requireChild, template } from '#element/render.ts';
import { PzmPositionGroupElement } from '#elements/position-group.ts';
import { isUnder } from '#elements/radio-group.ts';
import { bindDrag, capturePointer } from '#lib/pointer-drag.ts';
import { soleStep } from '#lib/positions.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-switch': PzmSwitch;
	}
}

const renderSwitch = template(
	/* HTML */ `
		<div class="pzm-switch">
			<span aria-hidden="true" class="pzm-switch-bushing"></span>
			<span aria-hidden="true" class="pzm-switch-bat"></span>
		</div>
	`,
	HTMLDivElement,
);

const renderPosition = template(
	/* HTML */ `
		<button class="pzm-switch-position" role="radio" type="button">
			<span class="pzm-switch-label"></span>
		</button>
	`,
	HTMLButtonElement,
);

const renderBare = template(
	/* HTML */ `<button class="pzm-switch-position" role="switch" type="button"></button>`,
	HTMLButtonElement,
);

interface BatPress {
	hasMoved: boolean;
	last: number;
	width: number;
}

const pressCenterZone = 0.08;

export class PzmSwitch extends PzmPositionGroupElement {
	protected readonly bare = renderBare();

	protected override readonly boxProbe: BoxProbe = {
		property: 'padding-top',
		selector: '.pzm-switch-label',
	};

	protected override readonly control = renderSwitch();

	protected readonly defaultOrientation = 'vertical';

	protected override readonly sheet = 'switch.css';

	readonly #bat = requireChild(this.control, '.pzm-switch-bat', HTMLSpanElement);

	#isClickSwallowed = false;

	protected override claimPress(index: number, event: PointerEvent): boolean {
		if (this.#isOnBat(event)) return true;

		const target = this.pressTarget(index);
		if (this.isOptionDisabled(target) || !this.isMomentary(target)) return false;

		capturePointer(this.control, event.pointerId);
		this.hold(target, event.pointerId);

		return true;
	}

	protected override connect(signal: AbortSignal): void {
		const group = this.control;

		super.connect(signal);

		this.bare.addEventListener(
			'click',
			(event) => {
				const isSwallowed =
					this.#isClickSwallowed && event instanceof PointerEvent && event.pointerType !== '';

				this.#isClickSwallowed = false;
				if (!isSwallowed) this.setChecked(!this.checked);
			},
			{ signal },
		);
		this.bare.addEventListener(
			'pointerdown',
			() => {
				this.#isClickSwallowed = false;
			},
			{ signal },
		);
		this.#bindBat(group, signal);
	}

	protected override releaseTarget(index: number): number | undefined {
		const target = this.pressTarget(index);

		return this.isMomentary(target) || this.isOptionDisabled(target) ? undefined : target;
	}

	protected override render(): void {
		if (!this.isBound()) return;

		super.render();
		this.#renderThrow(this.checkedIndex());
	}

	protected renderOption(): HTMLButtonElement {
		return renderPosition();
	}

	#bindBat(group: HTMLElement, signal: AbortSignal): void {
		bindDrag<BatPress>(
			group,
			{
				grab: (event) => {
					const isOnPosition = this.pressedIndex(event.target) >= 0;
					if (!isOnPosition || this.isDisabled() || !this.#isOnBat(event)) return;

					return {
						hasMoved: false,
						last: this.along(event),
						width: this.#bat.getBoundingClientRect().width,
					};
				},
				lift: (press, event) => {
					this.#isClickSwallowed = true;
					if (press.hasMoved || this.isDisabled()) return;
					if (!isUnder(this.control, event.clientX, event.clientY)) return;

					this.#pressBat(event);
				},
				move: (press, event) => {
					if (this.isDisabled()) return;

					const delta = this.along(event) - press.last;
					if (Math.abs(delta) < press.width / 4) return;

					press.hasMoved = true;
					press.last = this.along(event);
					this.#throwBy(Math.sign(delta), event.pointerId);
				},
			},
			signal,
		);
	}

	#hasSprungFrom(index: number): boolean {
		if (!this.isMomentary(index)) return false;

		this.releaseHold();

		return !this.isChecked(index);
	}

	#isOnBat(event: PointerEvent): boolean {
		return isUnder(this.#bat, event.clientX, event.clientY);
	}

	#pressBat(event: PointerEvent): void {
		const from = this.checkedIndex();
		const target = soleStep(this.positions(), from) ?? this.#sideStep(from, event);
		if (target === undefined) return;

		this.chooseByClick(target);
		this.refocusAt(this.checkedIndex());
	}

	#renderThrow(index: number): void {
		const count = this.positions().length;
		const at = index < 0 || count < 2 ? 0 : (2 * index) / (count - 1) - 1;

		this.control.style.setProperty('--_pzm-switch-at', String(at));
	}

	#sideStep(from: number, event: PointerEvent): number | undefined {
		const box = this.#bat.getBoundingClientRect();
		const [start, size] =
			this.orientation === 'horizontal' ? [box.left, box.width] : [box.top, box.height];
		const offset = (this.along(event) - start) / size - 0.5;
		const side = Math.abs(offset) < pressCenterZone ? 1 : Math.sign(offset);
		const toward = this.stepFrom(from, side);

		return toward === undefined || toward === from ? this.stepFrom(from, -side) : toward;
	}

	#throwBy(direction: number, pointerId: number): void {
		const from = this.checkedIndex();
		const target = this.stepFrom(from, direction);
		if (target === undefined || target === from || this.#hasSprungFrom(from)) return;

		if (this.isMomentary(target)) this.hold(target, pointerId);
		else this.select(target);
		this.refocusAt(this.checkedIndex());
	}
}
