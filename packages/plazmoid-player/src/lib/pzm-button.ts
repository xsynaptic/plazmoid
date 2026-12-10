import type { IconName, PlayerIcons } from '#types.ts';

import { cloneIcon } from '#lib/icons.ts';

interface ButtonRender {
	className?: string;
	icons: ReadonlyArray<SVGSVGElement>;
}

export function legendIcons(
	icons: PlayerIcons,
	names: ReadonlyArray<IconName>,
): Array<SVGSVGElement> {
	return names.map((name) => {
		const icon = cloneIcon(icons, name);

		icon.dataset.pzmWhen = name;

		return icon;
	});
}

export function renderPzmButton({ className, icons }: ButtonRender) {
	const button = document.createElement('pzm-button');

	if (className !== undefined) button.className = className;
	button.append(...icons);

	return button;
}
