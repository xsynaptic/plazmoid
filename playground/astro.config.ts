import type { AstroIntegration } from 'astro';

import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, fontProviders } from 'astro/config';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { devFixturePort } from './e2e/player/constants.ts';

const library = '@xsynaptic/plazmoid-ui';
const source = fileURLToPath(new URL('../packages/plazmoid-ui/src', import.meta.url));

const librarySource = {
	apply: 'serve' as const,
	config: () => ({
		define: { __DEV__: 'true' },
		resolve: {
			alias: [
				{
					find: new RegExp(String.raw`^${library}/themes/(.+\.css)$`),
					replacement: `${source}/themes/$1`,
				},
				{
					find: new RegExp(String.raw`^${library}/(.+\.css)$`),
					replacement: `${source}/styles/$1`,
				},
				{ find: new RegExp(`^${library}/(.+)$`), replacement: `${source}/$1.ts` },
				{ find: new RegExp(`^${library}$`), replacement: `${source}/index.ts` },
			],
		},
	}),
	name: 'library-source',
};

const playerFixtures = {
	hooks: {
		'astro:server:setup': ({ server }) => {
			const fixtures = spawn(
				process.execPath,
				['e2e/player/fixture-server.ts', String(devFixturePort)],
				{
					cwd: fileURLToPath(new URL('.', import.meta.url)),
					stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
				},
			);

			server.httpServer?.once('close', () => fixtures.kill());
		},
	},
	name: 'player-fixtures',
} satisfies AstroIntegration;

export default defineConfig({
	fonts: [
		{
			cssVariable: '--font-plex-sans',
			name: 'IBM Plex Sans',
			provider: fontProviders.google(),
			styles: ['normal', 'italic'],
			weights: [400, 500, 600, 700],
		},
		{
			cssVariable: '--font-plex-mono',
			fallbacks: ['monospace'],
			name: 'IBM Plex Mono',
			provider: fontProviders.google(),
			styles: ['normal'],
			weights: [400, 700],
		},
	],
	integrations: [react(), playerFixtures],
	vite: {
		plugins: [tailwindcss(), librarySource],
	},
});
