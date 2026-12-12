import type { BoxProbe } from '#lib/check-styles.ts';

import { requireChild, template } from '#element/render.ts';
import { createModulation } from '#elements/modulation.ts';
import { bindScale, isScaleChild } from '#elements/scale.ts';
import { PzmValueElement } from '#elements/value-element.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-dial': PzmDial;
	}
}

const renderDial = template(
	/* HTML */ `
		<div class="pzm-dial" role="slider" tabindex="0">
			<div class="pzm-dial-scale" aria-hidden="true"></div>
			<div class="pzm-dial-notches"></div>
			<div class="pzm-dial-ring"></div>
			<div class="pzm-dial-modulation"></div>
			<div class="pzm-dial-cap"></div>
			<div class="pzm-dial-indicator"></div>
			<div class="pzm-dial-readout" popover="manual">
				<span></span>
				<input
					autocomplete="off"
					class="pzm-dial-entry"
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

export class PzmDial extends PzmValueElement {
	static override readonly observedAttributes = [
		...PzmValueElement.observedAttributes,
		'endless',
		'modulation',
	];

	get endless(): boolean {
		return this.hasAttribute('endless');
	}

	set endless(isEndless: boolean) {
		this.reflect('endless', isEndless);
	}

	/** How far a modulation source can push the value, in value units; signed */
	// fallow-ignore-next-line code-duplication -- one accessor pair per reflected attribute
	get modulation(): number {
		return this.numberAttribute('modulation', 0);
	}

	set modulation(amount: number | undefined) {
		this.reflect('modulation', amount);
	}

	/** Where the value is right now with modulation applied; a property only, cheap to write every frame, fires nothing */
	// fallow-ignore-next-line code-duplication -- one accessor pair per property
	get modulationValue(): number | undefined {
		return this.#modulation.value();
	}

	set modulationValue(value: null | number | undefined) {
		this.#modulation.write(value, this.isBound() ? this.mapping() : undefined);
	}

	protected override readonly boxProbe: BoxProbe = {
		property: 'margin-bottom',
		selector: '[popover]',
	};

	protected override readonly control = renderDial();

	protected override readonly sheet = 'dial.css';

	readonly #modulation = createModulation(this.control, 'dial', (isModulated) => {
		this.toggleState('modulated', isModulated);
	});

	override connectedCallback(): void {
		this.upgradeProperties('endless', 'modulationValue', 'modulation');
		super.connectedCallback();
	}

	protected connect(signal: AbortSignal): void {
		const dial = this.control;

		bindScale(
			this,
			{ control: dial, marks: requireChild(dial, '.pzm-dial-scale', HTMLDivElement) },
			signal,
		);
		this.render();
		this.bindGestures(signal, () => this.upwardTravel('--_pzm-dial-travel'));
	}

	protected draw(): void {
		this.#modulation.draw({
			mapping: this.mapping(),
			modulation: this.endless ? 0 : this.modulation,
			origin: this.originValue(),
			value: this.value,
		});
	}

	protected override isWrapping(): boolean {
		return this.endless;
	}

	protected override usesChild(child: Node): boolean {
		return isScaleChild(child);
	}
}
