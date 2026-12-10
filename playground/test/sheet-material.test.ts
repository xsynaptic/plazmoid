import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';

import { sheetMaterial } from '#scripts/solos.ts';

const readmePath = path.join(import.meta.dirname, '../../packages/plazmoid-ui/README.md');

test('the README table lists the material each sheet is drawn with', async () => {
	const readme = await readFile(readmePath, 'utf8');
	const rows = [...readme.matchAll(/^\| `(.+?)\.css`\s*\|\s*(.*?)\s*\|$/gm)].map(
		([, sheet = '', material = '']) => [sheet, material === '' ? [] : material.split(', ')],
	);

	expect(Object.fromEntries(rows)).toEqual(sheetMaterial);
});
