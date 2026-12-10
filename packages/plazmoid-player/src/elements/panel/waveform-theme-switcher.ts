import type { PzmButton } from '@xsynaptic/plazmoid-ui';

import { template } from '@xsynaptic/plazmoid-ui/element';

import type { PlayerContext } from '#elements/player-context.ts';
import type { WaveformTheme } from '#types.ts';

import { anySignal } from '#lib/any-signal.ts';
import { cloneIcon } from '#lib/icons.ts';
import { renderPzmButton } from '#lib/pzm-button.ts';
import { stepIndex } from '#lib/step-index.ts';

interface ThemeRow {
	button: PzmButton;
	close: () => void;
	container: HTMLElement;
	context: PlayerContext;
	isKeyboard: boolean;
	signal: AbortSignal;
}

const renderRow = template(
	'<div class="pzm-popover pzm-theme-row" popover="manual" role="radiogroup" tabindex="-1"></div>',
	HTMLDivElement,
);

const renderSwatch = template(
	'<button class="pzm-theme-swatch" role="radio" type="button"></button>',
	HTMLButtonElement,
);

export function renderWaveformThemeSwitcher(
	context: PlayerContext,
	container: HTMLElement,
	signal: AbortSignal,
): PzmButton {
	const button = renderPzmButton({
		className: 'pzm-button-pill',
		icons: [cloneIcon(context.icons, 'waveformTheme')],
	});
	let opened: AbortController | undefined;

	button.setAttribute('aria-label', context.labels.waveformTheme);
	button.setAttribute('expanded', 'false');
	button.addEventListener(
		'click',
		(event) => {
			if (opened) {
				opened.abort();
				return;
			}

			const row = new AbortController();

			opened = row;
			row.signal.addEventListener('abort', () => {
				opened = undefined;
			});
			openThemeRow({
				button,
				close: () => {
					row.abort();
				},
				container,
				context,
				isKeyboard: event.detail === 0,
				signal: anySignal([signal, row.signal]),
			});
		},
		{ signal },
	);

	return button;
}

function paintSwatch(swatch: HTMLElement): void {
	const palette = getComputedStyle(swatch).getPropertyValue('--pzm-waveform-tint-palette').trim();
	if (palette === '') return;

	const stops = topLevelCount(palette) === 1 ? `${palette}, ${palette}` : palette;

	swatch.style.backgroundImage = `linear-gradient(90deg, ${stops})`;
}

function openThemeRow({ button, close, container, context, isKeyboard, signal }: ThemeRow): void {
	const { labels, report, view } = context;
	const { waveformTheme, waveformThemes } = view.getState();
	const row = renderRow();
	const swatches = waveformThemes.map((theme) => renderThemeSwatch(theme, waveformTheme));
	const closeToButton = (): void => {
		close();
		button.focus();
	};

	signal.addEventListener(
		'abort',
		() => {
			row.remove();
			button.setAttribute('expanded', 'false');
		},
		{ once: true },
	);
	row.setAttribute('aria-label', labels.waveformTheme);
	row.append(...swatches);
	container.append(row);
	placeRow(row, button);
	row.showPopover();
	button.setAttribute('expanded', 'true');

	for (const swatch of swatches) paintSwatch(swatch);

	// Safari draws a focus ring on a swatch focused by script after a tap
	const checked = isKeyboard ? swatches.find((swatch) => swatch.tabIndex === 0) : undefined;

	(checked ?? row).focus();

	row.addEventListener(
		'click',
		(event) => {
			const swatch = swatches.find((candidate) => candidate === event.target);
			const theme = swatch?.dataset.waveformTheme;
			if (theme === undefined) return;

			view.getState().setWaveformTheme(theme);
			report({ action: 'waveform-theme', origin: 'panel', theme });
			if (event.detail === 0) closeToButton();
			else close();
		},
		{ signal },
	);
	row.addEventListener(
		'keydown',
		(event) => {
			// Cancelled, or the overlay's dialog closes too
			if (event.key === 'Escape') {
				event.preventDefault();
				closeToButton();
				return;
			}

			const focused = swatches.findIndex((swatch) => swatch === event.target);
			const from = focused === -1 ? swatches.findIndex((swatch) => swatch.tabIndex === 0) : focused;
			const index = stepIndex(event.key, from, swatches.length);
			if (index === undefined) return;

			event.preventDefault();
			swatches[index]?.focus();
		},
		{ signal },
	);
	row.addEventListener(
		'focusout',
		({ relatedTarget }) => {
			if (!(relatedTarget instanceof Node)) return;
			if (row.contains(relatedTarget) || button.contains(relatedTarget)) return;

			close();
		},
		{ signal },
	);
	document.addEventListener(
		'click',
		(event) => {
			const path = event.composedPath();
			if (path.includes(row) || path.includes(button)) return;

			close();
		},
		{ signal },
	);
}

function placeRow(row: HTMLElement, button: HTMLElement): void {
	const range = document.createRange();

	range.selectNodeContents(button);

	const { bottom, right } = range.getBoundingClientRect();

	row.style.setProperty('--_pzm-theme-row-top', `${String(bottom)}px`);
	row.style.setProperty(
		'--_pzm-theme-row-right',
		`${String(document.documentElement.clientWidth - right)}px`,
	);
}

function renderThemeSwatch({ label, name }: WaveformTheme, current: string | undefined) {
	const swatch = renderSwatch();
	const isCurrent = name === current;

	swatch.dataset.waveformTheme = name;
	swatch.title = label;
	swatch.setAttribute('aria-label', label);
	swatch.setAttribute('aria-checked', String(isCurrent));
	swatch.tabIndex = isCurrent ? 0 : -1;

	return swatch;
}

function topLevelCount(list: string): number {
	let count = 1;
	let depth = 0;

	for (const character of list) {
		if (character === '(') depth += 1;
		else if (character === ')') depth -= 1;
		else if (character === ',' && depth === 0) count += 1;
	}

	return count;
}
