import { argv } from 'node:process';

const mutateFlag = argv.indexOf('--mutate');
const mutated = mutateFlag === -1 ? undefined : argv[mutateFlag + 1];
const packageName = /^packages\/([^/]+)\//.exec(mutated ?? '')?.[1] ?? 'plazmoid-ui';

export default {
	$schema: './node_modules/@stryker-mutator/core/schema/stryker-schema.json',
	clearTextReporter: { allowColor: false, maxTestsToLog: 2 },
	coverageAnalysis: 'perTest',
	ignorePatterns: [
		'**',
		'!package.json',
		'!pnpm-workspace.yaml',
		'!tsconfig.json',
		'!tsconfig.base.json',
		'!vitest.config.ts',
		'!stryker-seed.ts',
		'!vitest.project.ts',
		'!vitest.*.ts',
		`!packages/${packageName}/**`,
		`packages/${packageName}/node_modules/**`,
	],
	jsonReporter: { fileName: '.cache/stryker/mutation.json' },
	mutate: ['packages/plazmoid-ui/src/lib/**/*.ts'],
	packageManager: 'pnpm',
	plugins: ['@stryker-mutator/vitest-runner'],
	reporters: ['clear-text', 'json'],
	tempDirName: '.cache/stryker-tmp',
	testRunner: 'vitest',
	timeoutMS: 20_000,
	vitest: { configFile: `packages/${packageName}/vitest.config.ts` },
	warnings: { slow: false },
};
