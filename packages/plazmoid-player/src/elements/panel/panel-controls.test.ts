import type { Mock } from 'vitest';

import { getByRole } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { PanelControlsParts } from '#types.ts';

import { defaultLabels } from '#labels.ts';
import { mount, sampleTrack } from '#test/mount.ts';

type PanelControls = Mock<(parts: PanelControlsParts) => ReadonlyArray<Node>>;

function lastParts(panelControls: PanelControls): PanelControlsParts {
	const [parts] = panelControls.mock.lastCall ?? [];
	if (!parts) throw new Error('The panel controls were never drawn');

	return parts;
}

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

afterEach(() => {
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
