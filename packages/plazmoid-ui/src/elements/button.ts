import type { BoxProbe } from '#lib/check-styles.ts';
import type { Hold } from '#lib/hold.ts';

import { placeChildren, requireChild, template } from '#element/render.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { PzmFormElement } from '#elements/form-element.ts';
import { copyNode } from '#lib/copy-node.ts';
import { dirtyBoolean } from '#lib/dirty-boolean.ts';
import { bindHold } from '#lib/hold.ts';
import { bindKeyPress } from '#lib/key-press.ts';
import { capturePointer } from '#lib/pointer-drag.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-button': PzmButton;
	}
}

const renderButton = template(
	/* HTML */ `
		<button class="pzm-button" type="button"><span class="pzm-button-cap"></span></button>
	`,
	HTMLButtonElement,
);

const holdKeys = new Set([' ', 'Enter']);

const spinnerGlows = 11;

// The head is index 0 and goes last, so it paints over its trail
function renderSpinner(): HTMLSpanElement {
	const spinner = document.createElement('span');
	const path = document.createElement('span');

	spinner.className = 'pzm-button-spinner';
	spinner.setAttribute('aria-hidden', 'true');
	// The head breathes on this child under reduced motion, so a host's reset must spare it too
	path.dataset.pzmEssentialMotion = '';
	spinner.append(path);

	for (let index = spinnerGlows - 1; index >= 0; index -= 1) {
		const glow = document.createElement('span');

		glow.className = 'pzm-button-spinner-glow';
		glow.style.setProperty('--_pzm-button-spinner-index', String(index));
		path.append(glow);
	}

	return spinner;
}

const popupAttributes = {
	controls: 'aria-controls',
	expanded: 'aria-expanded',
	popup: 'aria-haspopup',
} as const;

const pressWhens = new Set(['pressed', 'released']);

function legendKind(part: Element): 'icon' | 'stacked' | 'text' | undefined {
	if (part.matches('.pzm-led, .pzm-button-spinner')) return undefined;
	if (part.matches('[data-pzm-stacked]')) return 'stacked';

	return part.localName === 'svg' ? 'icon' : 'text';
}

function markLegends(button: HTMLElement, cap: HTMLElement): void {
	const parts = [...cap.children];
	let isBlank = true;

	for (const part of parts) {
		const kind = legendKind(part);

		if (kind) isBlank = false;
		writeAttribute(part, 'data-legend', kind);
	}
	button.toggleAttribute('data-blank', isBlank);
	cap.toggleAttribute(
		'data-led',
		parts.some((part) => part.classList.contains('pzm-led')),
	);
}

export class PzmButton extends PzmFormElement {
	static override readonly observedAttributes = [
		...PzmFormElement.observedAttributes,
		...Object.keys(popupAttributes),
		'busy',
		'legend',
		'momentary',
		'pressed',
		'soft-disabled',
		'latching',
		'value',
	];

	get armed(): boolean {
		return this.hasAttribute('armed');
	}

	set armed(isArmed: boolean) {
		this.reflect('armed', isArmed);
	}

	get busy(): boolean {
		return this.hasAttribute('busy');
	}

	set busy(isBusy: boolean) {
		this.reflect('busy', isBusy);
	}

	get defaultPressed(): boolean {
		return this.hasAttribute('pressed');
	}

	set defaultPressed(isPressed: boolean) {
		this.reflect('pressed', isPressed);
	}

	get latching(): boolean {
		return this.hasAttribute('latching');
	}

	set latching(isLatching: boolean) {
		this.reflect('latching', isLatching);
	}

	/** Shows the legend child whose `data-pzm-when` has this name */
	get legend(): string | undefined {
		return this.getAttribute('legend') ?? undefined;
	}

	set legend(name: string | undefined) {
		this.reflect('legend', name);
	}

	get momentary(): boolean {
		return this.hasAttribute('momentary');
	}

	set momentary(isMomentary: boolean) {
		this.reflect('momentary', isMomentary);
	}

	get pressed(): boolean {
		return this.#pressed.isOn;
	}

	set pressed(isPressed: boolean | undefined) {
		this.#pressed.set(isPressed === true);
		this.render();
	}

	get softDisabled(): boolean {
		return this.hasAttribute('soft-disabled');
	}

	set softDisabled(isSoftDisabled: boolean) {
		this.reflect('soft-disabled', isSoftDisabled);
	}

	/** Submitted with the form while a latching button is pressed */
	get value(): string {
		return this.getAttribute('value') ?? 'on';
	}

	set value(value: string | undefined) {
		this.reflect('value', value);
	}

	protected override readonly boxProbe: BoxProbe = {
		property: 'padding-inline-start',
		ratio: '--_pzm-button-padding-ratio',
		selector: ".pzm-button-cap > [data-legend='text']",
	};

	protected override readonly control = renderButton();

	protected override readonly mirror = {
		copy: copyNode,
		place: (copies: Array<Node>) => {
			const cap = this.#cap;

			placeChildren(cap, this.#spinner ? [...copies, this.#spinner] : copies);
			markLegends(this.control, cap);
			this.#showLegend();
		},
	};

	protected override readonly sheet = 'button.css';

	readonly #cap = requireChild(this.control, '.pzm-button-cap', HTMLSpanElement);

	#holding: Hold | undefined;

	readonly #pressed = dirtyBoolean(this, 'pressed');

	#spinner: HTMLSpanElement | undefined;

	attributeChangedCallback(name: string): void {
		if (name === 'pressed') this.#pressed.attributeChanged();
		if (this.isDisabled() || this.#isSoftDisabled()) this.#holding?.release();
		this.render();
	}

	protected override activate(): void {
		this.control.click();
	}

	protected connect(signal: AbortSignal): void {
		const button = this.control;

		this.upgradeProperties(
			'armed',
			'busy',
			'defaultPressed',
			'legend',
			'momentary',
			'softDisabled',
			'latching',
			'pressed',
			'value',
		);
		this.render();

		button.addEventListener(
			'click',
			(event) => {
				// A native disabled button fires no click at all
				if (this.#isSoftDisabled()) {
					event.preventDefault();
					event.stopImmediatePropagation();
					return;
				}
				if (!this.latching) return;

				this.pressed = !this.pressed;
				this.dispatchEvent(new Event('change', { bubbles: true }));
			},
			{ signal },
		);
		this.#bindMomentary(button, signal);
		bindKeyPress(button, signal);
	}

	protected override disabledChanged(): void {
		if (this.isDisabled() || this.#isSoftDisabled()) this.#holding?.release();
		this.render();
	}

	protected override focusTarget(): HTMLElement {
		return this.control;
	}

	protected render(): void {
		if (!this.isBound()) return;

		const button = this.control;

		writeAttribute(button, 'disabled', this.isDisabled() ? '' : undefined);
		writeAttribute(button, 'aria-disabled', this.#isSoftDisabled() ? 'true' : undefined);
		writeAttribute(button, 'aria-busy', this.busy ? 'true' : undefined);
		this.#drawSpinner(button);
		writeAttribute(button, 'aria-pressed', this.latching ? String(this.pressed) : undefined);
		this.toggleState('pressed', this.pressed);
		this.forwardNaming(button, true);
		this.#forwardPopup(button);
		this.#showLegend();

		// eslint-disable-next-line unicorn/no-null -- `null` submits nothing
		const submitted = this.latching && this.pressed ? this.value : null;

		this.writeFormValue(submitted, String(this.pressed));
	}

	protected reset(): void {
		this.#pressed.reset();
		this.render();
	}

	protected restoreState(state: string): void {
		if (this.latching) this.pressed = state === 'true';
	}

	#bindMomentary(button: HTMLButtonElement, signal: AbortSignal): void {
		const holding = bindHold(
			button,
			{
				canHold: () => !this.isDisabled() && !this.#isSoftDisabled(),
				leave: 'blur',
				onHold: () => {
					this.#press(true);
				},
				onRelease: () => {
					this.#press(false);
				},
			},
			signal,
		);

		this.#holding = holding;
		button.addEventListener(
			'pointerdown',
			(event) => {
				if (event.button !== 0 || !this.#isMomentary()) return;

				capturePointer(button, event.pointerId);
				holding.hold(event.pointerId);
			},
			{ signal },
		);
		button.addEventListener(
			'keydown',
			(event) => {
				if (event.repeat || event.defaultPrevented) return;
				if (!holdKeys.has(event.key) || !this.#isMomentary()) return;

				holding.hold(event.key);
			},
			{ signal },
		);
	}

	#drawSpinner(button: HTMLButtonElement): void {
		const isLoading = this.busy && !this.isDisabled() && !this.#isSoftDisabled();

		if (!isLoading && !this.#spinner) return;

		if (!this.#spinner) {
			this.#spinner = renderSpinner();
			requireChild(button, '.pzm-button-cap', HTMLSpanElement).append(this.#spinner);
		}

		this.#spinner.toggleAttribute('data-pzm-essential-motion', isLoading);
	}

	#forwardPopup(button: HTMLButtonElement): void {
		for (const [name, aria] of Object.entries(popupAttributes)) {
			writeAttribute(button, aria, this.getAttribute(name) ?? undefined);
		}
	}

	#isMomentary(): boolean {
		return this.momentary && !this.latching;
	}

	#isOn(button: HTMLButtonElement): boolean {
		return (
			button.getAttribute('aria-pressed') === 'true' ||
			button.getAttribute('aria-expanded') === 'true' ||
			(this.momentary && this.pressed)
		);
	}

	#isSoftDisabled(): boolean {
		return this.softDisabled && !this.isDisabled();
	}

	#press(isPressed: boolean): void {
		this.pressed = isPressed;
		this.dispatchEvent(new Event('change', { bubbles: true }));
	}

	#showLegend(): void {
		const button = this.control;
		const legend = this.legend;
		const pressed = this.#isOn(button) ? 'pressed' : 'released';

		for (const part of button.querySelectorAll<HTMLElement | SVGElement>(
			':scope > .pzm-button-cap > [data-pzm-when]',
		)) {
			const when = part.dataset.pzmWhen ?? '';
			const isShown = pressWhens.has(when) ? when === pressed : when === legend;

			part.toggleAttribute('data-pzm-hidden', !isShown);
		}
	}
}
