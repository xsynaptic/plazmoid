import type { UserConfig } from 'tsdown';

import browserslist from 'browserslist';

// tsdown reads no browserslist config and spells iOS Safari `ios`; a range takes its lowest version
function toTarget(entry: string) {
	const [browser = '', versions = ''] = entry.split(' ', 2);
	const [lowest = ''] = versions.split('-', 1);

	return `${browser === 'ios_saf' ? 'ios' : browser}${lowest}`;
}

export const tsdownBase = {
	clean: ['dist'],
	dts: true,
	// A build warning fails the gate like any other check's
	failOnWarn: true,
	format: 'esm',
	minify: false,
	outDir: 'dist',
	platform: 'browser',
	publint: true,
	report: false,
	// Unset, tsdown targets the Node version in `engines`; a regex `v` flag passes through unlowered
	target: browserslist().map((entry) => toTarget(entry)),
	unbundle: true,
} satisfies UserConfig;
