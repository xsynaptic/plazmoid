/// <reference lib="dom" />
import { expect } from 'vitest';

// happy-dom computes no rule inside a layer, so the real sheets never pass the controls' style check

const hosts = [
	'button',
	'dial',
	'envelope',
	'keyboard',
	'meter',
	'number',
	'segmented',
	'slider',
	'spectrum',
	'switch',
	'ticker',
	'toggle',
	'waveform',
	'wavestrip',
	'xy',
];

// Zero specificity, so a test's own rules win
const standIn = `
	:where(${hosts.map((host) => `:has(> .pzm-${host})`).join(', ')}) { display: contents; }
	:where(${hosts.map((host) => `.pzm-${host}`).join(', ')}) { --_pzm-unit: 1px; --_pzm-unlit: #000; }
	:where(.pzm-led) { --_pzm-led-lens-ratio: 1; }
	:where(.pzm-ticker) { --_pzm-ticker-fade: 12px; }
`;

// That file tests the warnings this sheet silences
const isStyleCheckTest =
	expect.getState().testPath?.endsWith('check-styles.isolated.test.ts') === true;

if (!isStyleCheckTest) {
	const sheet = new CSSStyleSheet();

	sheet.replaceSync(standIn);
	document.adoptedStyleSheets = [sheet];
}
