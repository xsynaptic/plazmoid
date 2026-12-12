import type { Config } from 'stylelint';

const anyValue = ['/^.+$/'];

// Supported at the floor (Chrome 111, Safari 16.4, Firefox 128) but flagged, since Baseline 2022 sits just under it
const atFloor = {
	ignoreAtRules: ['property', 'container'],
	ignoreFunctions: ['color-mix', 'oklab', 'oklch', 'sin', 'cos', 'tan', 'atan2'],
	ignoreProperties: {
		container: anyValue,
		'container-type': anyValue,
		'forced-color-adjust': anyValue,
		outline: anyValue,
		'overscroll-behavior': anyValue,
		'user-select': anyValue,
	},
	ignoreSelectors: ['has', 'selection'],
	ignoreUnits: ['cqi', 'cqb'],
};

// Used on purpose above the floor; each note says what an older browser loses
const aboveFloor = {
	// A readout appears without its fade
	ignoreAtRules: ['starting-style'],
	ignoreFunctions: ['round'],
	ignoreProperties: {
		// Paired with `content-visibility`; the overlay's size-contained scrub row loses its reserved height
		'/^contain-intrinsic-(block-)?size$/': anyValue,
		// Prefixed at build
		'/^mask(-composite|-image|-repeat)?$/': anyValue,
		// Typed entry stays shut without anchor positioning, and every readout but the wavestrip's
		'/^position-(area|try-fallbacks)$/': anyValue,
		// Safari keeps the platform scrollbar on the queue and overlay lists
		'/^scrollbar-(color|width)$/': anyValue,
		// Off-screen queue rows and cue rows render in full, so a long list costs more to lay out
		'content-visibility': ['auto'],
		// Corners keep their radius and lose only the smoothing
		'corner-shape': anyValue,
		// Nothing is lost; the number box only undoes the value sheet's guarded `content`
		'field-sizing': ['fixed'],
		// A button's stacked legend centers on its line box rather than its ink, a little off its characters
		'text-box': anyValue,
	},
	ignoreSelectors: [
		// Flattened at build
		'nesting',
		// Every readout but the wavestrip's stays shut
		'popover-open',
	],
};

export default {
	extends: ['@xsynaptic/stylelint-config'],
	ignoreFiles: ['playground/src/pages/lab/**'],
	overrides: [
		{
			files: ['packages/*/src/**/*.css'],
			plugins: ['stylelint-plugin-use-baseline'],
			rules: {
				// Locals take a leading underscore, so a host can tell them from the tokens it may set
				'custom-property-pattern': '^_?pzm-[a-z0-9]+(-[a-z0-9]+)*$',
				'plugin/use-baseline': [
					true,
					{
						available: 2022,
						ignoreAtRules: [...atFloor.ignoreAtRules, ...aboveFloor.ignoreAtRules],
						ignoreFunctions: [...atFloor.ignoreFunctions, ...aboveFloor.ignoreFunctions],
						ignoreProperties: { ...atFloor.ignoreProperties, ...aboveFloor.ignoreProperties },
						ignoreSelectors: [...atFloor.ignoreSelectors, ...aboveFloor.ignoreSelectors],
						ignoreUnits: atFloor.ignoreUnits,
					},
				],
			},
		},
		{
			// Public tokens stay unset so a consumer can set them at any scope; the controls resolve them into private values
			files: ['packages/plazmoid-ui/src/styles/**/*.css'],
			rules: {
				'property-disallowed-list': ['/^--pzm-/'],
				'selector-disallowed-list': [
					'/:root/',
					// Only the pre-upgrade placeholder may name a tag, so a renamed element keeps every look
					String.raw`/(^|[\s>+~(])pzm-(button|dial|meter|segmented|slider)(?![\w-]|,|[^\s,]*:not\(:defined)/`,
				],
			},
		},
		{
			// The controls' themes, the player's theme and its icons set public tokens and nothing else
			files: [
				'packages/plazmoid-player/src/{icons,theme}.css',
				'packages/plazmoid-ui/src/themes/**/*.css',
			],
			rules: {
				'custom-property-pattern': '^pzm-[a-z0-9]+(-[a-z0-9]+)*$',
				'property-disallowed-list': ['/^--_/'],
			},
		},
	],
	reportDescriptionlessDisables: true,
	reportInvalidScopeDisables: true,
	reportNeedlessDisables: true,
	reportUnscopedDisables: true,
	rules: {
		// A fallow suppression sits directly under the comment explaining its rule, as stylelint's own commands may
		'comment-empty-line-before': [
			'always',
			{
				except: ['first-nested'],
				ignore: ['stylelint-commands'],
				ignoreComments: ['/^fallow-ignore/'],
			},
		],
	},
} satisfies Config;
