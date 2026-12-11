import { defineConfig, devices } from '@playwright/test';

const port = 4341;

export default defineConfig({
	forbidOnly: true,
	fullyParallel: true,
	grep: /@trace/,
	outputDir: './temp/playwright-trace-results',
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	reporter: [['dot']],
	retries: 0,
	testDir: './e2e',
	testIgnore: 'player/**',
	use: { baseURL: `http://localhost:${String(port)}` },
	webServer: {
		command: `astro preview --port ${String(port)} --ignore-lock`,
		env: { ASTRO_PREVIEW_BACKGROUND: '0' },
		reuseExistingServer: false,
		url: `http://localhost:${String(port)}/fixtures/`,
	},
});
