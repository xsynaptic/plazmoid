/// <reference lib="dom" />

class FakeElementInternals {
	formValue: unknown;

	role: string | undefined;

	get form(): HTMLFormElement | null {
		return this.#host.closest('form');
	}

	// happy-dom offers no way to construct a `NodeList`
	get labels(): NodeList {
		const host = this.#host;
		const labels = [...host.ownerDocument.querySelectorAll('label')].filter((label) =>
			label.htmlFor === '' ? label.contains(host) : host.id !== '' && label.htmlFor === host.id,
		);

		return labels as unknown as NodeList;
	}

	readonly #host: HTMLElement;

	constructor(host: HTMLElement) {
		this.#host = host;
	}

	setFormValue(value: unknown): void {
		this.formValue = value;
	}
}

HTMLElement.prototype.attachInternals = function (this: HTMLElement) {
	return new FakeElementInternals(this) as unknown as ElementInternals;
};

const openPopovers = new WeakSet<HTMLElement>();

HTMLElement.prototype.togglePopover = function (
	this: HTMLElement,
	options?: boolean | TogglePopoverOptions,
) {
	const force = typeof options === 'boolean' ? options : options?.force;
	const isOpen = force ?? !openPopovers.has(this);

	if (isOpen) openPopovers.add(this);
	else openPopovers.delete(this);

	return isOpen;
};

Object.defineProperty(navigator, 'userActivation', {
	configurable: true,
	value: { hasBeenActive: false, isActive: false },
});
