import { defineConfig, devices } from '@playwright/test';

import { fixtureOrigin } from './e2e/player/constants.ts';
import { strippedProject } from './e2e/stripped.ts';

const port = 4331;

const playground = { testIgnore: 'player/**' };
const player = { testDir: './e2e/player' };
const playerTrace = { trace: 'retain-on-failure' } as const;

// These check our own styling rules, so running them in Chromium is enough
const stylingSpecs = [
	'bare',
	'edges',
	'gloss',
	'label-legend',
	'led',
	'light',
	'meter',
	'modulated',
	'plain',
	'relief',
	'shared-tokens',
	'size',
	'solo',
	'spectrum',
	'wave-tint',
].map((name) => `${name}.spec.ts`);

const playerStylingSpecs = ['clock', 'derived-colours', 'screens', 'texture'].map(
	(name) => `${name}.spec.ts`,
);

// Only these behave differently on a phone, and `player-webkit` already runs the rest in the same engine
const playerPhoneSpecs = [
	'overlay',
	'panel',
	'playback',
	'progress',
	'queue-scroll',
	'regions',
	'track-menu',
].map((name) => `${name}.spec.ts`);

const otherEngine = { testIgnore: ['player/**', ...stylingSpecs] };
const otherPlayerEngine = { ...player, testIgnore: playerStylingSpecs };

// On macOS even headless WebKit opens a real window, and using Mission Control during a run gives its pages the wrong mouse position
const webkit = { retries: 2 };

const chromiumSilent = { launchOptions: { args: ['--mute-audio'] } };
const firefoxSilent = { launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } };

export default defineConfig({
	forbidOnly: true,
	fullyParallel: true,
	outputDir: './temp/playwright-results',
	projects: [
		{ ...playground, name: 'chromium', use: { ...devices['Desktop Chrome'] } },
		{ ...otherEngine, name: 'firefox', use: { ...devices['Desktop Firefox'] } },
		{ ...otherEngine, ...webkit, name: 'webkit', use: { ...devices['Desktop Safari'] } },
		{
			...playground,
			...webkit,
			grep: /@mobile/,
			name: 'mobile-webkit',
			use: { ...devices['iPhone 17'] },
		},
		{
			...playground,
			grep: /@stripped/,
			name: strippedProject,
			use: { ...devices['Desktop Chrome'] },
		},
		{
			...player,
			name: 'player-chromium',
			use: { ...devices['Desktop Chrome'], ...chromiumSilent, ...playerTrace },
		},
		{
			...otherPlayerEngine,
			name: 'player-firefox',
			use: { ...devices['Desktop Firefox'], ...firefoxSilent, ...playerTrace },
		},
		{
			...otherPlayerEngine,
			...webkit,
			name: 'player-webkit',
			use: { ...devices['Desktop Safari'], ...playerTrace },
		},
		{
			...player,
			...webkit,
			name: 'player-mobile-webkit',
			testMatch: playerPhoneSpecs,
			use: { ...devices['iPhone 17'], ...playerTrace },
		},
	],
	reporter: [['list'], ['html', { open: 'never', outputFolder: './temp/playwright-report' }]],
	retries: 0,
	testDir: './e2e',
	use: {
		baseURL: `http://localhost:${String(port)}`,
		trace: 'off',
	},
	// Never reused: a server left on these ports by another checkout would be tested in this one's place
	webServer: [
		// Astro 7 daemonizes preview when it detects an agent; `--ignore-lock` leaves a running preview alone
		{
			command: `astro preview --port ${String(port)} --ignore-lock`,
			env: { ASTRO_PREVIEW_BACKGROUND: '0' },
			reuseExistingServer: false,
			url: `http://localhost:${String(port)}/fixtures/`,
		},
		{
			command: 'node e2e/player/fixture-server.ts',
			reuseExistingServer: false,
			url: `${fixtureOrigin}/log`,
		},
	],
	workers: 4,
});
