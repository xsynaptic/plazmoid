import {
	getAstroConfig,
	getBrowserConfig,
	getConfig,
	getWebComponentConfig,
} from '@xsynaptic/eslint-config';
import globals from 'globals';

export default getConfig(
	[
		{
			ignores: [
				'**/dist/**',
				'**/.astro/**',
				'**/.cache/**',
				'**/temp/**',
				'.claude/**',
				'playground/src/pages/lab/**',
			],
		},
		{
			rules: {
				complexity: ['warn', { max: 8, variant: 'modified' }],
				'logical-assignment-operators': ['error', 'never'],
				'max-depth': ['warn', 3],
				'max-lines-per-function': ['warn', { max: 100, skipBlankLines: true, skipComments: true }],
				'max-params': ['warn', 3],
				'max-statements': ['warn', 25],
				// `__DEV__` is the name bundlers and other kits use for the build-time flag
				'unicorn/consistent-boolean-name': ['error', { ignore: ['^__DEV__$'] }],
				'unicorn/logical-assignment-operators': 'off',
				// The shared default of 5 makes room for schema chains, which this repo has none of
				'unicorn/max-nested-calls': ['error', { max: 4 }],
			},
		},
		{
			rules: {
				'@typescript-eslint/no-non-null-assertion': 'error',
				'@typescript-eslint/prefer-nullish-coalescing': 'error',
				'unicorn/consistent-compound-words': 'error',
				'unicorn/no-array-sort': 'error',
				'unicorn/no-invalid-argument-count': 'error',
				'unicorn/no-top-level-assignment-in-function': 'error',
			},
		},
		{
			files: [
				'**/*.test.ts',
				'packages/*/src/test/**/*.ts',
				'packages/*/test/**/*.ts',
				'packages/plazmoid-player/verify/**/*.ts',
				'playground/test/**/*.ts',
				'playground/e2e/**/*',
			],
			rules: {
				'unicorn/consistent-boolean-name': 'off',
				'unicorn/no-top-level-assignment-in-function': 'off',
			},
		},
		{
			files: ['stylelint.config.mjs'],
			rules: {
				'unicorn/no-null': 'off',
			},
		},
		{
			files: ['packages/plazmoid-ui/src/define.ts'],
			rules: {
				'perfectionist/sort-imports': ['error', { sortSideEffects: true, type: 'natural' }],
			},
		},
		{
			// Tone.js drives the playground's demo audio and nothing shipped
			files: ['packages/**/*'],
			rules: {
				'no-restricted-imports': ['error', { paths: ['tone'], patterns: ['tone/*'] }],
			},
		},
		{
			// Core stays free of wavedata's runtime; only its record types cross the seam
			files: ['packages/plazmoid-core/src/**/*'],
			rules: {
				'@typescript-eslint/no-restricted-imports': [
					'error',
					{
						paths: [
							{
								allowTypeImports: true,
								message: 'Core takes only types from wavedata; write `import type`',
								name: '@xsynaptic/plazmoid-wavedata',
							},
						],
						patterns: [
							{
								group: ['@xsynaptic/plazmoid-ui', '@xsynaptic/plazmoid-ui/*'],
								message: 'Core is headless; controls belong to the player.',
							},
						],
					},
				],
			},
		},
		// Everything shipped and everything the playground runs is browser code; only config files and scripts see Node
		getBrowserConfig(['packages/*/src/**/*', 'playground/src/**/*']),
		{
			// Specs and the capture script run in Node and hand functions to `page.evaluate`, which run in the page
			files: [
				'packages/plazmoid-player/verify/e2e/**/*',
				'packages/plazmoid-player/playwright.config.ts',
				'playground/e2e/**/*',
				'playground/scripts/**/*',
				'playground/playwright.config.ts',
			],
			languageOptions: {
				globals: { ...globals.node, ...globals.browser },
			},
			rules: {
				'unicorn/prefer-global-this': 'off',
			},
		},
		{
			// Prettier formats the `/* HTML */` literals these elements render from; the rule reindents what it just laid out
			files: ['packages/*/src/elements/**/*.ts'],
			rules: {
				'unicorn/template-indent': 'off',
			},
		},
		getWebComponentConfig(['packages/*/src/**/*.ts', 'playground/src/**/*.ts']),
		...getAstroConfig({ a11y: 'strict' }),
		{
			// Form-associated, so a wrapping `<label>` names them
			files: ['playground/src/**/*.astro'],
			rules: {
				'astro/jsx-a11y/label-has-associated-control': [
					'error',
					{ controlComponents: ['pzm-dial', 'pzm-button', 'pzm-segmented', 'pzm-slider'] },
				],
			},
		},
	],
	{
		restrictedSyntax: [
			{
				message:
					'Write a boolean attribute out as `name={true}`, so a search for it finds every use',
				selector: "JSXAttribute[value=null][name.type!='JSXNamespacedName']",
			},
		],
	},
);
