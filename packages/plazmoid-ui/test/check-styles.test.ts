import { expect, test, vi } from 'vitest';

import '#define/button.ts';
import '#define/dial.ts';
import '#define/number.ts';
import '#define/segmented.ts';

function nextFrame(): Promise<number> {
	return new Promise((resolve) => requestAnimationFrame(resolve));
}

test('a control without its sheets warns once per class, naming each import', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML = '<pzm-dial></pzm-dial><pzm-dial></pzm-dial>';
	await nextFrame();
	document.body.innerHTML = '<pzm-dial></pzm-dial>';
	await nextFrame();

	expect(warn).toHaveBeenCalledOnce();
	expect(warn.mock.calls[0]?.[0]).toContain(
		'@xsynaptic/plazmoid-ui/material/core.css and @xsynaptic/plazmoid-ui/dial.css (or controls.css)',
	);
	warn.mockRestore();
});

const sheetTokens = '--_pzm-unit: 1px; --_pzm-unlit: #000;';

test('a box property on the host is named once, since the host has no box', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.head.innerHTML = `<style>pzm-number { display: contents; margin-top: 4px; } .pzm-number { ${sheetTokens} --_pzm-number-inset-ratio: 0.2; padding-inline-start: 5px; }</style>`;
	document.body.innerHTML = '<pzm-number></pzm-number><pzm-number></pzm-number>';
	await nextFrame();

	expect(warn.mock.calls).toEqual([[expect.stringContaining('so its margin-top does nothing')]]);
	warn.mockRestore();
});

test('a padding the host zeroed is reported, and one the control zeroed by its own ratio or on a stacked legend is not', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.head.innerHTML = `<style>
		pzm-button, pzm-segmented { display: contents; }
		.pzm-button { ${sheetTokens} --_pzm-button-padding-ratio: 0.25; }
		.pzm-segmented { ${sheetTokens} --_pzm-segmented-padding-ratio: 0; }
		.pzm-button-cap > span, .pzm-segmented-cap { padding-inline-start: 0px; }
	</style>`;
	document.body.innerHTML =
		'<pzm-button><svg></svg><span data-pzm-button-stacked>30</span></pzm-button>';
	await nextFrame();
	expect(warn).not.toHaveBeenCalled();

	document.body.innerHTML =
		'<pzm-button><span>Tap</span></pzm-button><pzm-segmented value="a"><span data-pzm-value="a">A</span></pzm-segmented>';
	await nextFrame();

	expect(warn.mock.calls).toEqual([
		[expect.stringContaining('<pzm-button> has lost its padding-inline-start')],
	]);
	warn.mockRestore();
});
