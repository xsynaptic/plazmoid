import type { Page } from '@playwright/test';

import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { sheetMaterial, solos } from '../src/scripts/solos.ts';
import { collectConsole } from './console-messages.ts';

const stylesFolder = path.join(import.meta.dirname, '../../packages/plazmoid-ui/dist/styles');
const readmePath = path.join(import.meta.dirname, '../../packages/plazmoid-ui/README.md');

async function readImports(sheet: string): Promise<Array<string>> {
	const index = await readFile(path.join(stylesFolder, sheet), 'utf8');

	return [...index.matchAll(/@import '\.\/(.+?)';/g)].map(([, file = '']) => file);
}

async function readSheets(files: Array<string>): Promise<string> {
	const sheets = await Promise.all(
		files.map((file) => readFile(path.join(stylesFolder, file), 'utf8')),
	);

	return sheets.join('\n');
}

async function readEverySheet(): Promise<string> {
	const [material = '', ...controls] = await readImports('controls.css');

	return readSheets([...(await readImports(material)), ...controls]);
}

function readPaint(page: Page): Promise<Record<string, string>> {
	return page.locator('#solo').evaluate(async (solo) => {
		await new Promise((resolve) => {
			requestAnimationFrame(() => requestAnimationFrame(resolve));
		});

		const paint: Record<string, string> = {};
		const parts = [...solo.querySelectorAll('*')].flatMap((element, index) =>
			['', '::before', '::after'].map((pseudo) => ({
				name: `${String(index)} ${element.localName}.${element.classList.value}${pseudo}`,
				styles: getComputedStyle(element, pseudo),
			})),
		);

		for (const { name, styles } of parts) {
			for (const property of styles) {
				if (!property.startsWith('--'))
					paint[`${name} ${property}`] = styles.getPropertyValue(property);
			}
		}

		return paint;
	});
}

test('the README table lists the material each sheet is drawn with', async () => {
	const readme = await readFile(readmePath, 'utf8');
	const rows = [...readme.matchAll(/^\| `(.+?)\.css`\s*\|\s*(.*?)\s*\|$/gm)].map(
		([, sheet = '', material = '']) => [sheet, material === '' ? [] : material.split(', ')],
	);

	expect(Object.fromEntries(rows)).toEqual(sheetMaterial);
});

const warnings = [
	{ path: '/fixtures/bare/', warning: 'material/core.css' },
	...Object.entries(solos).flatMap(([solo, { warns }]) =>
		warns === undefined
			? []
			: [
					{
						path: `/fixtures/solo/${solo}/`,
						warning: ` draws blank without @xsynaptic/plazmoid-ui/${warns} (or controls.css)`,
					},
				],
	),
];

test('a control without the material, or without a sheet its markup needs, warns once and names it', async ({
	page,
}) => {
	const messages = collectConsole(page);

	for (const { path, warning } of warnings) {
		messages.length = 0;
		await page.goto(path);

		await expect.poll(() => messages, path).toEqual([expect.stringContaining(warning)]);
	}
});

for (const [solo, { warns }] of Object.entries(solos)) {
	if (warns !== undefined) continue;

	test(`${solo} paints with its material sheets and its own sheet alone, and the material holds in any order`, async ({
		page,
	}) => {
		const messages = collectConsole(page);

		await page.goto(`/fixtures/solo/${solo}/`);
		await expect(
			page.locator('#solo [class^="pzm-"]').filter({ visible: true }).first(),
		).toBeVisible();

		const alone = await readPaint(page);

		await page.addStyleTag({ content: await readEverySheet() });

		const whole = await readPaint(page);
		const changed = Object.keys(whole).filter((key) => whole[key] !== alone[key]);

		expect(changed.map((key) => `${key}: ${String(alone[key])} -> ${String(whole[key])}`)).toEqual(
			[],
		);

		const material = await readImports('material.css');

		await page.addStyleTag({ content: await readSheets(material.toReversed()) });

		const reversed = await readPaint(page);

		expect(Object.keys(whole).filter((key) => whole[key] !== reversed[key])).toEqual([]);
		expect(messages).toEqual([]);
	});
}
