export type RenderMetadata<Subject extends Array<unknown>> = (
	...subject: Subject
) => Node | string | undefined;

const renderCell = template('<span class="pzm-row-metadata"></span>', HTMLSpanElement);

// A throw renders no cell, as a hook that throws is reported and passed over
export function guardedRender<Subject extends Array<unknown>>(
	render: RenderMetadata<Subject> | undefined,
): RenderMetadata<Subject> | undefined {
	if (!render) return undefined;

	return (...subject) => {
		try {
			return render(...subject);
		} catch (error) {
			reportError(error);
			return;
		}
	};
}

// Inside the row's button, so it joins the row's accessible name
export function writeMetadataCell(button: HTMLElement, content: Node | string | undefined): void {
	button.querySelector(':scope > .pzm-row-metadata')?.remove();
	if (content === undefined || content === '') return;

	const cell = renderCell();

	cell.append(content);
	button.append(cell);
}
import { template } from '@xsynaptic/plazmoid-ui/element';
