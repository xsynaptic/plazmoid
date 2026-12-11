export interface DirtyBoolean {
	attributeChanged: () => void;
	readonly isOn: boolean;
	reset: () => void;
	set: (isOn: boolean) => void;
}

export function dirtyBoolean(element: Element, attribute: string): DirtyBoolean {
	let live: boolean | undefined;

	return {
		attributeChanged: () => {
			live = undefined;
		},
		get isOn() {
			return live ?? element.hasAttribute(attribute);
		},
		reset: () => {
			live = undefined;
		},
		set: (isOn) => {
			live = isOn;
		},
	};
}
