import type { PressOwner } from '#lib/press-arbiter.ts';

import { requireChild, template } from '#element/render.ts';
import { writeText } from '#element/write-text.ts';
import { PzmValueElement } from '#elements/value-element.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-number': PzmNumber;
	}
}

const renderNumber = template(
	/* HTML */ `
		<div class="pzm-number" role="spinbutton" tabindex="0">
			<span aria-hidden="true" class="pzm-number-decrement"></span>
			<span aria-hidden="true" class="pzm-number-value"></span>
			<input
				autocomplete="off"
				class="pzm-number-entry"
				enterkeyhint="done"
				hidden
				spellcheck="false"
				type="text"
			/>
			<span aria-hidden="true" class="pzm-number-increment"></span>
		</div>
	`,
	HTMLDivElement,
);

export class PzmNumber extends PzmValueElement {
	static override readonly observedAttributes = [...PzmValueElement.observedAttributes, 'arrows'];

	get arrows(): boolean {
		return this.hasAttribute('arrows');
	}

	set arrows(isShown: boolean) {
		this.reflect('arrows', isShown);
	}

	get press(): 'none' | 'step' {
		return this.getAttribute('press') === 'step' ? 'step' : 'none';
	}

	set press(gesture: 'none' | 'step' | undefined) {
		this.reflect('press', gesture);
	}

	protected override readonly control = renderNumber();

	protected override readonly sheet = 'number.css';

	readonly #decrement = requireChild(this.control, '.pzm-number-decrement', HTMLSpanElement);

	readonly #digits = requireChild(this.control, '.pzm-number-value', HTMLSpanElement);

	readonly #increment = requireChild(this.control, '.pzm-number-increment', HTMLSpanElement);

	override connectedCallback(): void {
		this.upgradeProperties('arrows', 'press');
		super.connectedCallback();
	}

	protected connect(signal: AbortSignal): void {
		this.render();
		this.bindGestures(signal, () => this.upwardTravel('--_pzm-number-travel'));
	}

	protected override controlRole(): 'spinbutton' {
		return 'spinbutton';
	}

	protected draw(): void {
		this.control.toggleAttribute('data-arrows', this.arrows);
		writeText(this.#digits, this.valueText);
	}

	protected override pressOwners(): Array<PressOwner<unknown>> {
		return this.arrowOwners([
			[this.#decrement, 'ArrowDown'],
			[this.#increment, 'ArrowUp'],
		]);
	}

	protected override tapTarget(): number | undefined {
		if (this.press !== 'step') return undefined;

		const mapping = this.mapping();
		const next = mapping.keyTarget('ArrowUp', this.value);

		return next === undefined || next === this.value ? mapping.bounds[0] : next;
	}
}
