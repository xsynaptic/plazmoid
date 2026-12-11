import { letGo } from '#lib/let-go.ts';
import { toNumber } from '#lib/math.ts';

// eslint-disable-next-line wc/define-tag-after-class-definition -- abstract; only subclasses are defined
export abstract class PzmBaseElement extends HTMLElement {
	#connection: AbortController | undefined;

	connectedCallback(): void {
		if (this.#connection) return;

		const connection = new AbortController();

		this.#connection = connection;
		try {
			this.connect(connection.signal);
		} catch (error) {
			connection.abort();
			this.#connection = undefined;
			throw error;
		}
	}

	connectedMoveCallback(): void {
		// Defined so `moveBefore` from a persisting router keeps every binding
	}

	// Without `moveBefore` (Safari), a persisting router disconnects and reconnects in one task
	disconnectedCallback(): void {
		const connection = this.#connection;
		if (!connection) return;

		queueMicrotask(() => {
			if (this.#connection !== connection) return;

			// Pointer capture and focus went with the removal, so nothing else ends a held gesture
			if (this.isConnected) {
				letGo(connection.signal);
				return;
			}

			connection.abort();
			this.#connection = undefined;
		});
	}

	protected abstract connect(signal: AbortSignal): void;

	protected connectionSignal(): AbortSignal | undefined {
		return this.#connection?.signal;
	}

	protected isBound(): boolean {
		return this.#connection !== undefined;
	}

	protected numberAttribute(name: string, fallback: number): number {
		const parsed = toNumber(this.getAttribute(name));

		return Number.isFinite(parsed) ? parsed : fallback;
	}

	protected optionalNumberAttribute(name: string): number | undefined {
		const value = this.numberAttribute(name, NaN);

		return Number.isNaN(value) ? undefined : value;
	}

	// Never compared; a host attribute set again resets the value a gesture left dirty
	protected reflect(name: string, value: boolean | null | number | string | undefined): void {
		if (typeof value !== 'number' && typeof value !== 'string' && value !== true) {
			this.removeAttribute(name);
			return;
		}

		this.setAttribute(name, value === true ? '' : value.toString());
	}

	// A property set before upgrade shadows its accessor
	protected upgradeProperties(...names: Array<keyof this>): void {
		for (const name of names) {
			if (!Object.hasOwn(this, name)) continue;

			const value = this[name];

			Reflect.deleteProperty(this, name);
			this[name] = value;
		}
	}
}
