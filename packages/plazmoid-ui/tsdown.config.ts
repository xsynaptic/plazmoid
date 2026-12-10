import type { UserConfig } from 'tsdown';

import { defineConfig } from 'tsdown';

import { tsdownBase } from '../../tsdown.base.ts';

const shared = {
	...tsdownBase,
	entry: ['src/index.ts', 'src/define.ts', 'src/define/*.ts', 'src/element.ts'],
} satisfies UserConfig;

export default defineConfig([
	{
		...shared,
		define: { __DEV__: 'true' },
		outDir: 'dist/dev',
		publint: false,
		sourcemap: true,
	},
	{
		...shared,
		copy: [
			{ from: 'src/styles/*.css', to: 'dist/styles' },
			{ from: 'src/styles/material/*.css', to: 'dist/styles/material' },
			{ from: 'src/themes/*.css', to: 'dist/themes' },
		],
		define: { __DEV__: 'false' },
		dts: false,
		outDir: 'dist/default',
	},
]);
