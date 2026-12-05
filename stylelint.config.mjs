/** @type {import('stylelint').Config} */
export default {
	extends: ['@xsynaptic/stylelint-config'],
	overrides: [
		{
			// Locals take a leading underscore, so a host can tell them from the tokens it may set
			files: ['packages/plazmoid-player/src/styles/**/*.css'],
			rules: { 'custom-property-pattern': '^(_?pzm|sonic)-[a-z0-9]+(-[a-z0-9]+)*$' },
		},
		{
			files: ['packages/plazmoid-player/src/{icons,theme}.css'],
			rules: { 'custom-property-pattern': '^pzm-[a-z0-9]+(-[a-z0-9]+)*$' },
		},
	],
	reportDescriptionlessDisables: true,
	reportInvalidScopeDisables: true,
	reportNeedlessDisables: true,
	reportUnscopedDisables: true,
};
