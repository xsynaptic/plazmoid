import type { BoxProbe } from '#lib/check-styles.ts';
import type { Mirror } from '#lib/mirror-children.ts';

import { PzmBaseElement } from '#element/base-element.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { checkStyles } from '#lib/check-styles.ts';
import { mirrorChildren } from '#lib/mirror-children.ts';
import { attachControl, checkChildren, hostWatch } from '#lib/owned-control.ts';

declare const __DEV__: boolean;

const namingAttributes = ['aria-describedby', 'aria-label', 'aria-labelledby'];

const canReferElements = 'ariaLabelledByElements' in Element.prototype;

function writeLabelledBy(target: Element, labels: Array<Element>): void {
	const current = target.ariaLabelledByElements;
	if (
		current?.length === labels.length &&
		labels.every((label, index) => label === current[index])
	) {
		return;
	}

	target.ariaLabelledByElements = labels;
}

export abstract class PzmElement extends PzmBaseElement {
	static readonly observedAttributes = [...namingAttributes, 'disabled'];

	static #labelCount = 0;

	get disabled(): boolean {
		return this.hasAttribute('disabled');
	}

	set disabled(isDisabled: boolean) {
		this.reflect('disabled', isDisabled);
	}

	declare protected readonly boxProbe: BoxProbe | undefined;

	declare protected readonly control: HTMLElement | undefined;

	protected readonly internals = this.attachInternals();

	declare protected readonly mirror: Omit<Mirror, 'control'> | undefined;

	declare protected readonly sheet: string | undefined;

	declare protected readonly sheetToken: `--_pzm-${string}` | undefined;

	readonly #states = new Set<string>();

	static #labelId(label: Element): string {
		if (label.id === '') {
			PzmElement.#labelCount += 1;
			label.id = `pzm-label-${String(PzmElement.#labelCount)}`;
		}

		return label.id;
	}

	override blur(): void {
		this.#focused()?.blur();
	}

	override connectedCallback(): void {
		this.upgradeProperties('disabled');
		if (this.isBound()) return;

		if (this.control) attachControl(this, this.control);
		super.connectedCallback();

		const { boxProbe: box, control, sheet, sheetToken: token } = this;
		const signal = this.connectionSignal();

		if (control && signal) this.#keepControl(control, signal);

		if (__DEV__ && control && sheet !== undefined)
			checkStyles(this, { box, control, sheet, token });
	}

	override focus(options?: FocusOptions): void {
		const target = this.focusTarget();
		if (!target) {
			super.focus(options);
			return;
		}

		if (!this.isDisabled() && !this.#focused()) target.focus(options);
	}

	protected focusTarget(): HTMLElement | undefined {
		return undefined;
	}

	protected forwardNaming(target: Element, isNamed: boolean): void {
		const labels = isNamed ? this.namingLabels() : [];

		for (const name of namingAttributes) {
			// `ariaLabelledByElements` holds the attribute, empty
			if (name === 'aria-labelledby' && labels.length > 0) continue;

			const value = this.getAttribute(name);

			writeAttribute(target, name, isNamed && value !== null ? value : undefined);
		}
		if (labels.length > 0) this.#writeLabels(target, labels);
	}

	protected hasState(state: string): boolean {
		return this.#states.has(state);
	}

	// happy-dom matches `:disabled` on no custom element, and an element not form-associated never matches
	protected isDisabled(): boolean {
		return this.disabled || this.matches(':disabled');
	}

	protected namingLabels(): Array<Element> {
		return [];
	}

	protected stateTarget(): Element | undefined {
		return this.control;
	}

	protected toggleState(state: string, isOn: boolean): void {
		if (isOn) this.#states.add(state);
		else this.#states.delete(state);
		this.stateTarget()?.toggleAttribute(`data-pzm-${state}`, isOn);
	}

	protected usesChild(_child: Node): boolean {
		return false;
	}

	#focused(): HTMLElement | undefined {
		const root = this.getRootNode();
		const active =
			root instanceof ShadowRoot ? root.activeElement : this.ownerDocument.activeElement;

		return active instanceof HTMLElement && this.contains(active) ? active : undefined;
	}

	// A morph against server HTML, or a stray `innerHTML`, deletes the control
	#keepControl(control: HTMLElement, signal: AbortSignal): void {
		if (this.mirror) {
			mirrorChildren(this, { ...this.mirror, control }, signal);
			return;
		}

		const keep = (): void => {
			attachControl(this, control);
			if (__DEV__)
				checkChildren(
					this,
					[...this.childNodes].filter((child) => child !== control && !this.usesChild(child)),
				);
		};
		const observer = new MutationObserver(keep);

		keep();
		observer.observe(this, hostWatch);
		signal.addEventListener(
			'abort',
			() => {
				observer.disconnect();
			},
			{ once: true },
		);
	}

	#writeLabels(target: Element, labels: Array<Element>): void {
		if (canReferElements) {
			writeLabelledBy(target, labels);
			return;
		}

		const ids = labels.map((label) => PzmElement.#labelId(label));

		writeAttribute(target, 'aria-labelledby', ids.join(' '));
	}
}
