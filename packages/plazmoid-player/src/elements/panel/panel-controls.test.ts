import type { Mock } from 'vitest';

import { getAllByRole, getByRole, queryByRole } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { PanelControlsParts } from '#types.ts';

import { defaultLabels } from '#labels.ts';
import { mount, sampleTrack } from '#test/mount.ts';

type PanelControls = Mock<(parts: PanelControlsParts) => ReadonlyArray<Node>>;

function lastParts(panelControls: PanelControls): PanelControlsParts {
	const [parts] = panelControls.mock.lastCall ?? [];
	if (!parts) throw new Error('The panel controls were never drawn');

	return parts;
}

const waveformThemes = [
	{ label: 'Ember', name: 'ember' },
	{ label: 'Mono', name: 'mono' },
];

async function openControls(mounted: ReturnType<typeof mount>): Promise<HTMLElement> {
	mounted.view.getState().setPanelOpen(true);

	return vi.waitFor(() => {
		const controls = mounted.root.querySelector<HTMLElement>('.pzm-panel-controls');
		if (!controls) throw new Error('The panel has no controls yet');

		return controls;
	});
}

async function openRegion(panelControls: PanelControls) {
	const mounted = mount('pzm-panel', { root: { panelControls } });
	const controls = await openControls(mounted);

	await vi.waitFor(() => {
		expect(panelControls).toHaveBeenCalled();
	});

	return { ...mounted, controls };
}

function siteButton(label: string): HTMLButtonElement {
	const button = document.createElement('button');

	button.textContent = label;

	return button;
}

async function openSwitcher(options: Parameters<typeof mount>[1] = {}) {
	const mounted = mount('pzm-panel', { ...options, view: { waveformThemes } });
	const controls = await openControls(mounted);
	const switcher = await vi.waitFor(() =>
		getByRole(controls, 'button', { name: defaultLabels.waveformTheme }),
	);

	switcher.click();

	const row = getByRole(mounted.root, 'radiogroup', { name: defaultLabels.waveformTheme });

	return { ...mounted, controls, row, switcher };
}

beforeEach(() => {
	Object.defineProperty(HTMLElement.prototype, 'showPopover', {
		configurable: true,
		value: vi.fn(),
	});
});

afterEach(() => {
	Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
	document.head.replaceChildren();
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('the panel controls', () => {
	test('draws the stock zoom pair, out before in, without a renderer', async () => {
		const controls = await openControls(mount('pzm-panel'));

		expect([...controls.children].map((button) => button.getAttribute('aria-label'))).toEqual([
			defaultLabels.zoomOut,
			defaultLabels.zoomIn,
		]);
	});

	test('draws what the renderer returns, in its order, handed the root and the view store', async () => {
		const themes = siteButton('Themes');
		const panelControls: PanelControls = vi.fn(({ zoomIn, zoomOut }) => [zoomIn, themes, zoomOut]);
		const { controls, root, view } = await openRegion(panelControls);
		const parts = lastParts(panelControls);

		expect([...controls.children]).toStrictEqual([parts.zoomIn, themes, parts.zoomOut]);
		expect(parts.container).toBe(root);
		expect(parts.view).toBe(view);
		expect(panelControls).toHaveBeenCalledOnce();
	});

	test('keeps a stock zoom button working where the site puts it, soft-disabled at the last level', async () => {
		const group = document.createElement('div');
		const panelControls: PanelControls = vi.fn(({ zoomIn }) => {
			group.append(zoomIn);

			return [group];
		});
		const { view } = await openRegion(panelControls);
		const zoomIn = getByRole(group, 'button', { name: defaultLabels.zoomIn });

		view.getState().setPanelZoom(160);
		zoomIn.click();

		expect(view.getState().panelPxPerSecond).toBe(240);
		expect(zoomIn.getAttribute('aria-disabled')).toBe('true');
	});

	test('draws the stock pair and reports a renderer that throws', async () => {
		const reportError = vi.fn();
		const failure = new Error('controls');

		vi.stubGlobal('reportError', reportError);

		const panelControls: PanelControls = vi.fn(() => {
			throw failure;
		});
		const { controls } = await openRegion(panelControls);
		const { zoomIn, zoomOut } = lastParts(panelControls);

		expect([...controls.children]).toStrictEqual([zoomOut, zoomIn]);
		expect(reportError).toHaveBeenCalledExactlyOnceWith(failure);
	});

	test('ends the signal when the panel closes, and draws fresh controls on the next open', async () => {
		const panelControls: PanelControls = vi.fn(({ zoomIn, zoomOut }) => [zoomOut, zoomIn]);
		const mounted = await openRegion(panelControls);
		const first = lastParts(panelControls);

		mounted.view.getState().setPanelOpen(false);
		await vi.waitFor(() => {
			expect(first.signal.aborted).toBe(true);
		});

		await openControls(mounted);
		await vi.waitFor(() => {
			expect(panelControls).toHaveBeenCalledTimes(2);
		});

		expect(lastParts(panelControls).signal.aborted).toBe(false);
		expect(lastParts(panelControls).zoomIn).not.toBe(first.zoomIn);
	});

	test("hands the overlay's open dialog as the container, and ends the signal as the overlay closes", async () => {
		const panelControls: PanelControls = vi.fn(({ zoomIn, zoomOut }) => [zoomOut, zoomIn]);
		const mounted = mount('pzm-overlay', { root: { panelControls } });
		const dialog = mounted.part.querySelector('dialog');

		mounted.store.getState().loadQueue([sampleTrack('a')]);
		mounted.view.getState().setPanelOpen(true);
		mounted.view.getState().setOverlayOpen(true);
		await vi.waitFor(() => {
			expect(panelControls).toHaveBeenCalledOnce();
		});

		const parts = lastParts(panelControls);

		expect(parts.container).toBe(dialog);
		expect(dialog?.contains(parts.zoomIn)).toBe(true);

		mounted.view.getState().setOverlayOpen(false);

		expect(parts.signal.aborted).toBe(true);
	});
});

describe('the waveform theme switcher', () => {
	test('is left out without a theme list, so a site without themes sees no change', async () => {
		const controls = await openControls(mount('pzm-panel'));

		await vi.waitFor(() => getByRole(controls, 'button', { name: defaultLabels.zoomIn }));
		expect(queryByRole(controls, 'button', { name: defaultLabels.waveformTheme })).toBeNull();
	});

	test('opens its row in the root rather than the clipping panel, and the row goes when the panel closes', async () => {
		const { root, row, view } = await openSwitcher();

		expect(row.parentElement).toBe(root);
		expect(getAllByRole(row, 'radio').map((swatch) => swatch.getAttribute('aria-checked'))).toEqual(
			['true', 'false'],
		);

		view.getState().setPanelOpen(false);

		await vi.waitFor(() => {
			expect(row.isConnected).toBe(false);
		});
	});

	test('a pick sets the theme, reports one press, closes the row and hands focus back', async () => {
		const onPress = vi.fn();
		const { row, switcher, view } = await openSwitcher({ root: { onPress } });

		getByRole(row, 'radio', { name: 'Mono' }).click();

		expect(view.getState().waveformTheme).toBe('mono');
		expect(onPress).toHaveBeenCalledExactlyOnceWith({
			action: 'waveform-theme',
			origin: 'panel',
			theme: 'mono',
		});
		expect(row.isConnected).toBe(false);
		expect(switcher.contains(document.activeElement)).toBe(true);
	});

	test('arrows move between swatches without picking, and Escape closes the row and cancels the key a dialog would close on', async () => {
		const { row, view } = await openSwitcher();
		const [ember, mono] = getAllByRole(row, 'radio');

		expect(document.activeElement).toBe(ember);

		ember?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
		expect(document.activeElement).toBe(mono);
		expect(view.getState().waveformTheme).toBe('ember');

		const escape = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' });

		mono?.dispatchEvent(escape);

		expect(escape.defaultPrevented).toBe(true);
		expect(row.isConnected).toBe(false);
	});

	test('a tap opens the row focused on itself, since Safari draws a ring on a swatch focused by script after a tap', async () => {
		const mounted = mount('pzm-panel', { view: { waveformThemes } });
		const controls = await openControls(mounted);
		const switcher = await vi.waitFor(() =>
			getByRole(controls, 'button', { name: defaultLabels.waveformTheme }),
		);

		switcher.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

		const row = getByRole(mounted.root, 'radiogroup');

		expect(document.activeElement).toBe(row);

		row.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
		expect(document.activeElement).toBe(getByRole(row, 'radio', { name: 'Mono' }));
	});

	test('tabbing out of the row closes it', async () => {
		const { row, switcher } = await openSwitcher();
		const [ember] = getAllByRole(row, 'radio');
		const elsewhere = siteButton('Elsewhere');

		document.body.append(elsewhere);
		ember?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: elsewhere }));
		expect(row.isConnected).toBe(false);

		switcher.click();
		const reopened = getByRole(document.body, 'radiogroup');

		reopened.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: switcher }));
		expect(reopened.isConnected).toBe(true);
	});

	test('a press outside closes the row, and a press on the switcher closes it rather than reopening it', async () => {
		const first = await openSwitcher();

		document.body.click();
		expect(first.row.isConnected).toBe(false);

		first.switcher.click();
		const row = getByRole(first.root, 'radiogroup');

		first.switcher.click();
		expect(row.isConnected).toBe(false);
	});

	test('a site that drops the part shows no switcher, even with a theme list', async () => {
		const panelControls: PanelControls = vi.fn(({ zoomIn, zoomOut }) => [zoomOut, zoomIn]);
		const mounted = mount('pzm-panel', { root: { panelControls }, view: { waveformThemes } });
		const controls = await openControls(mounted);

		await vi.waitFor(() => {
			expect(panelControls).toHaveBeenCalled();
		});
		expect(queryByRole(controls, 'button', { name: defaultLabels.waveformTheme })).toBeNull();
	});

	test('draws a gradient for a one-colour palette, which a list of one cannot make on its own', async () => {
		const sheet = document.createElement('style');

		sheet.textContent = `
			[data-waveform-theme='ember'] { --pzm-tint-palette: rgb(127, 29, 29), #fca5a5; }
			[data-waveform-theme='mono'] { --pzm-tint-palette: #f00; }
		`;
		document.head.append(sheet);

		const { row } = await openSwitcher();

		expect(getByRole(row, 'radio', { name: 'Mono' }).style.backgroundImage).toBe(
			'linear-gradient(90deg, #f00, #f00)',
		);
		expect(getByRole(row, 'radio', { name: 'Ember' }).style.backgroundImage).toBe(
			'linear-gradient(90deg, rgb(127, 29, 29), #fca5a5)',
		);
	});
});
