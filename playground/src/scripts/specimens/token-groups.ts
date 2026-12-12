interface TokenBase {
	from?: string;
	label: string;
	resolved?: string;
	token: string;
}

interface ColourToken extends TokenBase {
	kind: 'colour';
}

interface RangeToken extends TokenBase {
	kind: 'range';
	max: number;
	min: number;
	step: number;
	unit: '' | 'deg' | 'ms' | 'px' | 'rem';
}

// The first option is the baseline: the token left unset
interface ChoiceToken extends TokenBase {
	kind: 'choice';
	options: Array<{ label: string; value: string }>;
}

export type Token = ChoiceToken | ColourToken | RangeToken;

interface TokenGroup {
	from: string;
	name: string;
	tokens: Array<Token>;
}

function colour(
	label: string,
	token: string,
	options: Pick<TokenBase, 'from' | 'resolved'> = {},
): ColourToken {
	return { ...options, kind: 'colour', label, token };
}

function range(
	label: string,
	token: string,
	[min, max, step, unit = '']: [number, number, number, RangeToken['unit']?],
): RangeToken {
	return { kind: 'range', label, max, min, step, token, unit };
}

export function resolvedProperty(token: Token): string {
	return token.resolved ?? token.token.replace('--pzm-', '--_pzm-');
}

export const tokenGroups: Array<TokenGroup> = [
	{
		from: '.pzm-dial',
		name: 'Material',
		tokens: [
			colour('lit', '--pzm-lit'),
			colour('unlit', '--pzm-unlit'),
			colour('cap', '--pzm-cap'),
			colour('cap hover', '--pzm-cap-hover'),
			colour('cap lit', '--pzm-cap-lit', { resolved: '--_pzm-cap-rest' }),
			colour('cap lit hover', '--pzm-cap-lit-hover', { resolved: '--_pzm-cap-hover' }),
			colour('cap disabled', '--pzm-cap-disabled', { resolved: '--_pzm-cap-rest' }),
			colour('ink', '--pzm-ink', { resolved: '--_pzm-ink' }),
			colour('ink disabled', '--pzm-ink-disabled', { resolved: '--_pzm-ink-disabled' }),
			colour('focus', '--pzm-focus'),
			{
				...range('focus glow', '--pzm-focus-glow', [0, 1, 0.05]),
				resolved: '--_pzm-focus-strength',
			},
			{
				kind: 'choice',
				label: 'focus width',
				options: [
					{ label: 'none', value: '' },
					{ label: '1px', value: '1px' },
					{ label: '2px', value: '2px' },
					{ label: '3px', value: '3px' },
				],
				token: '--pzm-focus-width',
			},
			range('focus offset', '--pzm-focus-offset', [-4, 4, 1, 'px']),
			range('disabled opacity', '--pzm-disabled-opacity', [0.2, 1, 0.05]),
			colour('dimmed', '--pzm-dimmed', { resolved: '--_pzm-lit-off' }),
			colour('modulation', '--pzm-modulation', {
				from: '.pzm-dial-modulation',
				resolved: '--_pzm-dial-modulation',
			}),
			colour('glass', '--pzm-glass', { from: '.pzm-screen' }),
			colour('glass text', '--pzm-glass-text', { from: '.pzm-screen' }),
			colour('readout glass', '--pzm-readout-glass', {
				from: '.pzm-dial-readout',
				resolved: '--_pzm-glass',
			}),
			{
				...range('readout depth', '--pzm-readout-depth', [0, 1, 0.05]),
				from: '.pzm-dial-readout',
			},
			{
				kind: 'choice',
				label: 'glass font',
				options: [
					{ label: 'inherit', value: '' },
					{ label: 'mono', value: 'ui-monospace, monospace' },
					{ label: 'serif', value: 'ui-serif, serif' },
					{ label: 'rounded', value: 'ui-rounded, system-ui' },
				],
				token: '--pzm-glass-font',
			},
			colour('lit ok', '--pzm-lit-ok', { from: '.pzm-button-cap > .pzm-led' }),
			colour('buffered', '--pzm-buffered', {
				from: '.pzm-slider',
				resolved: '--_pzm-slider-buffered',
			}),
			colour('marker', '--pzm-marker', {
				from: '.pzm-wavestrip',
				resolved: '--_pzm-marker-default',
			}),
			colour('lit warning', '--pzm-lit-warning', { from: '.pzm-meter' }),
			colour('lit danger', '--pzm-lit-danger', { from: '.pzm-meter' }),
			range('light tilt', '--pzm-light-tilt', [-60, 60, 1, 'deg']),
			range('relief', '--pzm-relief', [0, 1, 0.05]),
			range('gloss', '--pzm-gloss', [0, 2, 0.05]),
			range('detent zone', '--pzm-detent-zone', [0, 40, 1, 'px']),
			{
				...range('readout size', '--pzm-readout-size', [1, 3, 0.125, 'rem']),
				from: '.pzm-dial-readout',
			},
		],
	},
	{
		from: '.pzm-dial',
		name: 'Dial',
		tokens: [
			range('size', '--pzm-dial-size', [1.5, 8, 0.25, 'rem']),
			range('ring', '--pzm-dial-ring-ratio', [0, 0.25, 0.005]),
			range('gap', '--pzm-dial-gap-ratio', [0, 0.15, 0.005]),
			range('indicator', '--pzm-dial-indicator-ratio', [0.01, 0.15, 0.005]),
			range('indicator taper', '--pzm-dial-indicator-taper', [0, 1, 0.05]),
			range('face drift', '--pzm-dial-face-drift', [0, 0.5, 0.01]),
			range('sweep', '--pzm-dial-sweep', [180, 360, 5, 'deg']),
			range('dot', '--pzm-dial-dot', [5, 90, 1, 'deg']),
			range('notch', '--pzm-dial-notch-ratio', [0, 0.2, 0.005]),
			range('scale', '--pzm-dial-scale-ratio', [0, 0.4, 0.005]),
			range('scale font', '--pzm-dial-scale-font-ratio', [0.05, 0.4, 0.005]),
			range('ridge pitch', '--pzm-dial-ridge-pitch', [2, 12, 0.5, 'px']),
			range('travel', '--pzm-dial-travel', [40, 400, 10, 'px']),
		],
	},
	{
		from: '.pzm-button',
		name: 'Button',
		tokens: [
			range('size', '--pzm-button-size', [1.25, 6, 0.25, 'rem']),
			range('aspect', '--pzm-button-aspect-ratio', [1, 5, 0.1]),
			range('gap', '--pzm-button-gap-ratio', [0, 0.15, 0.005]),
			range('corner', '--pzm-button-radius-ratio', [0, 0.5, 0.01]),
			range('bevel', '--pzm-button-bevel-ratio', [0, 0.25, 0.005]),
			range('icon', '--pzm-button-icon-ratio', [0.2, 0.8, 0.01]),
			range('led', '--pzm-button-led-ratio', [0.1, 0.4, 0.01]),
			range('icon with led', '--pzm-button-led-icon-ratio', [0.15, 0.6, 0.01]),
			range('font', '--pzm-button-font-ratio', [0.15, 0.6, 0.01]),
			range('stacked font', '--pzm-button-stacked-font-ratio', [0.1, 0.4, 0.01]),
			range('padding', '--pzm-button-padding-ratio', [0, 0.6, 0.01]),
			range('depth', '--pzm-button-depth-ratio', [0, 0.1, 0.005]),
			range('press scale', '--pzm-button-press-scale', [0.85, 1, 0.005]),
			range('latched scale', '--pzm-button-latched-scale', [0.85, 1, 0.005]),
		],
	},
	{
		from: '.pzm-slider',
		name: 'Slider',
		tokens: [
			range('size', '--pzm-slider-size', [1.25, 4, 0.25, 'rem']),
			range('length', '--pzm-slider-length', [4, 20, 0.5, 'rem']),
			range('groove', '--pzm-slider-groove-ratio', [0, 0.4, 0.005]),
			range('groove ends', '--pzm-slider-groove-radius-ratio', [0, 0.5, 0.01]),
			range('groove anchor', '--pzm-slider-groove-anchor', [0, 1, 0.05]),
			range('cap', '--pzm-slider-cap-ratio', [0.2, 1.5, 0.01]),
			range('corner', '--pzm-slider-radius-ratio', [0, 0.5, 0.01]),
			range('bevel', '--pzm-slider-bevel-ratio', [0, 0.25, 0.005]),
			range('indicator', '--pzm-slider-indicator-ratio', [0.01, 0.15, 0.005]),
			colour('indicator colour', '--pzm-slider-indicator'),
			range('scale', '--pzm-slider-scale-ratio', [0, 1, 0.01]),
			range('scale font', '--pzm-slider-scale-font-ratio', [0.1, 0.6, 0.01]),
		],
	},
	{
		from: '.pzm-wavestrip',
		name: 'Wavestrip',
		tokens: [
			range('size', '--pzm-wavestrip-size', [2, 6, 0.25, 'rem']),
			range('bar pitch', '--pzm-wavestrip-bar-pitch', [1, 8, 0.5, 'px']),
			range('gap', '--pzm-wavestrip-bar-gap-ratio', [0, 0.8, 0.01]),
			range('bar corner', '--pzm-wavestrip-bar-radius-ratio', [0, 0.5, 0.01]),
			range('marker', '--pzm-wavestrip-marker-ratio', [0.04, 0.3, 0.005]),
			colour('unplayed', '--pzm-unplayed', { resolved: '--_pzm-wavestrip-wave' }),
			colour('scrub', '--pzm-scrub', { resolved: '--_pzm-wavestrip-scrub' }),
			{
				...range('cancel zone', '--pzm-cancel-zone', [0, 120, 4, 'px']),
				resolved: '--_pzm-wavestrip-cancel-zone',
			},
		],
	},
	{
		from: '.pzm-waveform',
		name: 'Waveform',
		tokens: [
			range('size', '--pzm-waveform-size', [3, 10, 0.25, 'rem']),
			range('length', '--pzm-waveform-length', [8, 24, 0.5, 'rem']),
			range('edge shade', '--pzm-waveform-edge-shade', [0, 1, 0.01]),
			colour('base', '--pzm-waveform-base'),
			colour('peaks', '--pzm-waveform-peaks'),
			range('peaks depth', '--pzm-waveform-peaks-depth', [0, 1, 0.05]),
			range('outline curve', '--pzm-waveform-outline-curve', [0, 1, 1]),
			range('peaks spread', '--pzm-waveform-peaks-spread', [0, 40, 1, 'ms']),
			range('tint steps', '--pzm-waveform-tint-steps', [0, 6, 1]),
			range('tint sensitivity', '--pzm-waveform-tint-sensitivity', [3, 24, 0.5]),
			range('tint smoothing', '--pzm-waveform-tint-smoothing', [0, 300, 10, 'ms']),
			range('tint onset edge', '--pzm-waveform-tint-onset-edge', [0, 1, 0.05]),
			range('tint hardness', '--pzm-waveform-tint-hardness', [0, 1, 0.05]),
		],
	},
	{
		from: '.pzm-segmented',
		name: 'Segmented',
		tokens: [
			range('size', '--pzm-segmented-size', [1.25, 4, 0.25, 'rem']),
			range('gap', '--pzm-segmented-gap-ratio', [0, 0.2, 0.005]),
			range('corner', '--pzm-segmented-radius-ratio', [0, 0.5, 0.01]),
			range('bevel', '--pzm-segmented-bevel-ratio', [0, 0.25, 0.005]),
			range('depth', '--pzm-segmented-depth-ratio', [0, 0.1, 0.005]),
			range('press scale', '--pzm-segmented-press-scale', [0.85, 1, 0.005]),
			range('latched scale', '--pzm-segmented-latched-scale', [0.85, 1, 0.005]),
			range('font', '--pzm-segmented-font-ratio', [0.15, 0.6, 0.01]),
			range('padding', '--pzm-segmented-padding-ratio', [0, 0.6, 0.01]),
			range('icon', '--pzm-segmented-icon-ratio', [0.2, 0.8, 0.01]),
		],
	},
	{
		from: '.pzm-switch',
		name: 'Switch',
		tokens: [
			range('size', '--pzm-switch-size', [1, 6, 0.25, 'rem']),
			range('reach', '--pzm-switch-reach-ratio', [0, 0.5, 0.01]),
			range('bat', '--pzm-switch-bat-ratio', [0.1, 0.6, 0.01]),
			range('bushing', '--pzm-switch-bushing-ratio', [0.2, 1, 0.01]),
			range('font', '--pzm-switch-font-ratio', [0.15, 0.8, 0.01]),
		],
	},
	{
		from: '.pzm-toggle',
		name: 'Toggle',
		tokens: [
			range('size', '--pzm-toggle-size', [1, 6, 0.25, 'rem']),
			range('travel', '--pzm-toggle-travel-ratio', [0.3, 1.5, 0.01]),
			range('gap', '--pzm-toggle-gap-ratio', [0, 0.2, 0.005]),
			range('corner', '--pzm-toggle-radius-ratio', [0, 0.5, 0.01]),
			range('bevel', '--pzm-toggle-bevel-ratio', [0, 0.25, 0.005]),
			range('depth', '--pzm-toggle-depth-ratio', [0, 0.1, 0.005]),
			range('press scale', '--pzm-toggle-press-scale', [0.85, 1, 0.005]),
			range('font', '--pzm-toggle-font-ratio', [0.15, 0.6, 0.01]),
			range('icon', '--pzm-toggle-icon-ratio', [0.2, 0.8, 0.01]),
			range('led', '--pzm-toggle-led-ratio', [0.1, 0.5, 0.01]),
		],
	},
	{
		from: '.pzm-button-cap > .pzm-led',
		name: 'LED',
		tokens: [
			range('size', '--pzm-led-size', [0.25, 2, 0.0625, 'rem']),
			range('lens', '--pzm-led-lens-ratio', [0.3, 1, 0.01]),
		],
	},
	{
		from: '.pzm-ring',
		name: 'Ring',
		tokens: [
			range('ring', '--pzm-ring-ratio', [0, 0.25, 0.005]),
			range('gap', '--pzm-ring-gap-ratio', [0, 0.25, 0.005]),
			range('sweep', '--pzm-ring-sweep', [30, 360, 5, 'deg']),
		],
	},
	{
		from: '.pzm-xy',
		name: 'XY pad',
		tokens: [
			range('size', '--pzm-xy-size', [3, 16, 0.25, 'rem']),
			range('aspect', '--pzm-xy-aspect-ratio', [0.5, 3, 0.05]),
			range('puck', '--pzm-xy-puck-ratio', [0.05, 0.4, 0.005]),
		],
	},
	{
		from: '.pzm-envelope',
		name: 'Envelope',
		tokens: [
			range('size', '--pzm-envelope-size', [3, 10, 0.25, 'rem']),
			range('aspect', '--pzm-envelope-aspect-ratio', [1, 6, 0.1]),
			range('inset', '--pzm-envelope-inset-ratio', [0, 0.3, 0.01]),
			range('handle', '--pzm-envelope-handle-ratio', [0.05, 0.4, 0.005]),
			range('handle ring', '--pzm-envelope-handle-stroke-ratio', [0.005, 0.1, 0.005]),
			range('line', '--pzm-envelope-line-ratio', [0.005, 0.1, 0.005]),
			range('curve handle', '--pzm-envelope-curve-ratio', [0.03, 0.3, 0.005]),
		],
	},
	{
		from: '.pzm-number',
		name: 'Number box',
		tokens: [
			range('size', '--pzm-number-size', [1, 4, 0.125, 'rem']),
			range('aspect', '--pzm-number-aspect-ratio', [1, 5, 0.1]),
			range('text', '--pzm-number-text-ratio', [0.2, 0.8, 0.01]),
			range('travel', '--pzm-number-travel', [40, 400, 10, 'px']),
		],
	},
	{
		from: '.pzm-keyboard',
		name: 'Keyboard',
		tokens: [
			range('size', '--pzm-keyboard-size', [3, 12, 0.25, 'rem']),
			colour('white', '--pzm-keyboard-white', {
				from: ".pzm-keyboard-key[data-pzm-key='white']",
				resolved: '--_pzm-keyboard-rest',
			}),
			colour('black', '--pzm-keyboard-black', {
				from: ".pzm-keyboard-key[data-pzm-key='black']",
				resolved: '--_pzm-keyboard-rest',
			}),
			range('white width', '--pzm-keyboard-white-width-ratio', [0.1, 0.3, 0.005]),
			range('black length', '--pzm-keyboard-black-length-ratio', [0.4, 0.8, 0.01]),
			range('black width', '--pzm-keyboard-black-width-ratio', [0.4, 0.8, 0.01]),
			range('gap', '--pzm-keyboard-gap-ratio', [0, 0.04, 0.001]),
			range('corner', '--pzm-keyboard-radius-ratio', [0, 0.1, 0.005]),
			range('front', '--pzm-keyboard-front-ratio', [0, 0.15, 0.005]),
			range('press', '--pzm-keyboard-press-ratio', [0, 1, 0.05]),
			range('dot', '--pzm-keyboard-dot-ratio', [0.2, 0.8, 0.01]),
		],
	},
	{
		from: '.pzm-meter',
		name: 'Meter',
		tokens: [
			range('size', '--pzm-meter-size', [0.25, 1.5, 0.0625, 'rem']),
			range('length', '--pzm-meter-length', [3, 20, 0.5, 'rem']),
			{
				...range('pitch', '--pzm-meter-segment-pitch', [2, 12, 0.5, 'px']),
				resolved: '--_pzm-meter-pitch',
			},
			range('gap', '--pzm-meter-gap-ratio', [0, 0.6, 0.01]),
			range('segment corner', '--pzm-meter-segment-radius-ratio', [0, 0.5, 0.01]),
			range('hot from', '--pzm-meter-hot-from', [-60, 0, 1]),
			range('clip from', '--pzm-meter-clip-from', [-60, 0, 1]),
			range('corner', '--pzm-meter-radius-ratio', [0, 0.5, 0.01]),
		],
	},
	{
		from: '.pzm-screen',
		name: 'Screen',
		tokens: [
			range('size', '--pzm-screen-size', [1.5, 6, 0.25, 'rem']),
			range('corner', '--pzm-screen-radius-ratio', [0, 0.5, 0.01]),
			range('inset', '--pzm-screen-inset-ratio', [0, 0.3, 0.01]),
			range('glass depth', '--pzm-glass-depth', [0, 1, 0.05]),
			range('glass texture', '--pzm-glass-texture', [0, 1, 0.25]),
			range('glass scan', '--pzm-glass-scan', [0, 6, 0.25]),
			range('glass bloom', '--pzm-glass-bloom', [0, 1, 0.05]),
			range('glass curve', '--pzm-glass-curve', [-1, 1, 0.05]),
		],
	},
	{
		from: '.pzm-plate',
		name: 'Plate',
		tokens: [
			range('depth', '--pzm-plate-depth', [-0.25, 0.25, 0.0125, 'rem']),
			range('corner', '--pzm-plate-radius', [0, 2, 0.0625, 'rem']),
		],
	},
];
