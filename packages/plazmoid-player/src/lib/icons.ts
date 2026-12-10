import { template } from '@xsynaptic/plazmoid-ui/element';

import type { IconName, PlayerIcons } from '#types.ts';

// Keyed by each root's own record, since a page can mount several roots with different icons
const renderers = new WeakMap<PlayerIcons, Map<IconName, () => SVGSVGElement>>();

export function cloneIcon(icons: PlayerIcons, name: IconName): SVGSVGElement {
	let byName = renderers.get(icons);

	if (!byName) {
		byName = new Map();
		renderers.set(icons, byName);
	}

	let render = byName.get(name);

	if (!render) {
		const { body, viewBox } = icons[name];

		render = template(
			`<svg aria-hidden="true" data-pzm-icon="${name}" viewBox="${viewBox.join(' ')}">${body}</svg>`,
			SVGSVGElement,
		);
		byName.set(name, render);
	}

	return render();
}

export function clonePlayingIcon(icons: PlayerIcons): SVGSVGElement {
	const icon = cloneIcon(icons, 'playing');

	icon.classList.add('pzm-row-playing');

	return icon;
}
