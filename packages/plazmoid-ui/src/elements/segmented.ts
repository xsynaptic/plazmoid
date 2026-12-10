import type { BoxProbe } from '#lib/check-styles.ts';

import { template } from '#element/render.ts';
import { PzmRadioGroupElement } from '#elements/radio-group.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-segmented': PzmSegmented;
	}
}

const renderSegmented = template(
	/* HTML */ `<div class="pzm-segmented" role="radiogroup"></div>`,
	HTMLDivElement,
);

const renderOption = template(
	/* HTML */ `
		<button class="pzm-segmented-option" role="radio" type="button">
			<span class="pzm-segmented-cap"></span>
		</button>
	`,
	HTMLButtonElement,
);

export class PzmSegmented extends PzmRadioGroupElement {
	protected override readonly boxProbe: BoxProbe = {
		property: 'padding-inline-start',
		ratio: '--_pzm-segmented-padding-ratio',
		selector: '.pzm-segmented-cap',
	};

	protected override readonly control = renderSegmented();

	protected override readonly sheet = 'segmented.css';

	protected renderOption(): HTMLButtonElement {
		return renderOption();
	}
}
