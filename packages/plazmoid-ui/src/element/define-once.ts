declare const __DEV__: boolean;

export function defineOnce(tag: string, elementClass: CustomElementConstructor): void {
	const registered = customElements.get(tag);

	if (registered === elementClass) return;

	if (registered) {
		if (__DEV__) {
			console.warn(
				`<${tag}> is already registered by another class, so this copy never runs; two copies of its package are probably loaded`,
			);
		}
		return;
	}

	customElements.define(tag, elementClass);
}
