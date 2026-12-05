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

		icon.dataset.sonicWhen = name;

		return icon;
	});
}

export function renderSonicButton({ className, icons }: ButtonRender) {
	const button = document.createElement('sonic-button');

	if (className !== undefined) button.className = className;
	button.append(...icons);

	return button;
}
