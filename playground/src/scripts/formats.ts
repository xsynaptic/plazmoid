import type {
	PzmDial,
	PzmNumber,
	PzmSlider,
	PzmWaveform,
	PzmWavestrip,
} from '@xsynaptic/plazmoid-ui';

import { formatClock } from '@xsynaptic/plazmoid-ui';

import { channelCurves, echoModes, filterTypes, tapeStyles } from '#scripts/stop-names.ts';

interface Format {
	entry?: (value: number) => string;
	format: (value: number) => string;
	parse?: (text: string) => number;
}

const wholeTicks = 192;
const killDecibels = -60;

function parseNumber(text: string): number {
	// eslint-disable-next-line unicorn/prefer-number-coercion -- reads the number off the front of "5 kHz", where `Number` gives NaN
	return Number.parseFloat(text.replace('−', '-'));
}

function formatBeats(value: number): string {
	return value < 1 ? `1/${String(Math.round(1 / value))}` : String(value);
}

function parseBeats(text: string): number {
	const [numerator = NaN, denominator = 1] = text.split('/').map(Number);

	return numerator / denominator;
}

const noteKinds = [
	['', 1, 1],
	['D', 3, 2],
	['T', 2, 3],
] as const;

function formatNote(ticks: number): string {
	for (const [suffix, over, under] of noteKinds) {
		const denominator = (wholeTicks * over) / (ticks * under);

		if (Number.isSafeInteger(Math.log2(denominator))) return `1/${String(denominator)}${suffix}`;
	}

	return String(ticks);
}

function parseNote(text: string): number {
	const match = /^1\/(\d+)([dt])?$/i.exec(text.trim());
	if (!match) return NaN;

	const ticks = wholeTicks / Number(match[1]);
	const kind = match[2]?.toLowerCase();

	if (kind === 'd') return ticks * 1.5;

	return kind === 't' ? (ticks * 2) / 3 : ticks;
}

function formatDecibels(value: number): string {
	return `${value.toFixed(1).replace('-', '−')} dB`;
}

function formatClockTenths(seconds: number): string {
	const minutes = Math.floor(seconds / 60);
	const rest = (seconds - minutes * 60).toFixed(1).padStart(4, '0');

	return `${String(minutes)}:${rest}`;
}

function floorTo(seconds: number, digits: number): number {
	const scale = 10 ** digits;

	return Math.floor(seconds * scale) / scale;
}

function namedStops(names: ReadonlyArray<string>): Format {
	return {
		format: (value) => names[value] ?? String(value),
		parse: (text) => {
			const index = names.findIndex((name) => name.toLowerCase() === text.trim().toLowerCase());

			return index === -1 ? NaN : index;
		},
	};
}

function parseScaled(text: string, unit: RegExp): number {
	const value = parseNumber(text);

	return unit.test(text) ? value * 1000 : value;
}

const formats = new Map<string, Format>([
	['beats', { format: formatBeats, parse: parseBeats }],
	[
		'bpm',
		{
			entry: (value) => value.toFixed(1),
			format: (value) => `${value.toFixed(1)} BPM`,
			parse: parseNumber,
		},
	],
	['channel-curve', namedStops(channelCurves.labels)],
	['clock', { format: formatClock }],
	['clock-tenths', { format: (value) => formatClockTenths(floorTo(value, 1)) }],
	['db', { format: formatDecibels, parse: parseNumber }],
	[
		'db-kill',
		{
			format: (value) => (value <= killDecibels ? '−∞ dB' : formatDecibels(value)),
			parse: (text) => (/∞|inf/i.test(text) ? killDecibels : parseNumber(text)),
		},
	],
	['degrees', { format: (value) => `${String(value)}°`, parse: parseNumber }],
	['echo-mode', namedStops(echoModes.labels)],
	['filter', namedStops(filterTypes.labels)],
	[
		'hertz',
		{
			format: (value) =>
				value >= 1000
					? `${(value / 1000).toFixed(value >= 10_000 ? 1 : 2)} kHz`
					: `${value < 10 ? value.toFixed(2) : String(Math.round(value))} Hz`,
			parse: (text) => parseScaled(text, /k/i),
		},
	],
	[
		'milliseconds',
		{
			format: (value) =>
				value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${String(Math.round(value))} ms`,
			parse: (text) => parseScaled(text.trim(), /^[^m]*s$/i),
		},
	],
	['note', { format: formatNote, parse: parseNote }],
	[
		'pan',
		{
			format: (value) => {
				if (value === 0) return 'C';

				return value < 0 ? `L${String(-value)}` : `R${String(value)}`;
			},
			parse: (text) => {
				const trimmed = text.trim();
				const value = parseNumber(trimmed.replace(/^[lr]/i, ''));

				return /^l/i.test(trimmed) ? -value : value;
			},
		},
	],
	['percent', { format: (value) => `${String(value)}%`, parse: parseNumber }],
	['seconds', { format: (value) => `${String(floorTo(value, 0))} s` }],
	['seconds-tenths', { format: (value) => `${floorTo(value, 1).toFixed(1)} s` }],
	[
		'semitones',
		{
			format: (value) => `${value > 0 ? '+' : ''}${String(value).replace('-', '−')} st`,
			parse: parseNumber,
		},
	],
	[
		'signed-percent',
		{ format: (value) => `${value > 0 ? '+' : ''}${String(value)}%`, parse: parseNumber },
	],
	['tape-style', namedStops(tapeStyles.labels)],
]);

export function formatterFor(name: string): ((value: number) => string) | undefined {
	return formats.get(name)?.format;
}

type FormattedControl = PzmDial | PzmNumber | PzmSlider | PzmWaveform | PzmWavestrip;

export function applyFormat(control: FormattedControl, name: string): void {
	const format = formats.get(name);
	if (!format) return;

	control.dataset.format = name;
	control.formatEntry = format.entry;
	control.formatValue = format.format;
	control.parseValue = format.parse;
}

for (const control of document.querySelectorAll<FormattedControl>('[data-format]')) {
	applyFormat(control, control.dataset.format ?? '');
}
