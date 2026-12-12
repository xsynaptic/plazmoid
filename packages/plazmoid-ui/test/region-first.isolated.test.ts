import { assert, expect, test } from 'vitest';

import '#define/region.ts';

import { installCanvasFakes } from './canvas-fakes.ts';

test('a region defined and connected before its strip is drawn when the strip connects', async () => {
	installCanvasFakes();
	document.body.innerHTML = `
		<pzm-wavestrip max="300">
			<pzm-region aria-label="Loop" end="130" start="100"></pzm-region>
		</pzm-wavestrip>
	`;

	const region = document.querySelector('pzm-region');
	assert(region, 'The page has no region');
	expect(region.start).toBe(100);

	await import('#define/wavestrip.ts');

	const part = document.querySelector('.pzm-wavestrip-regions > .pzm-region');

	expect(part?.getAttribute('aria-valuenow')).toBe('100');
	expect(part?.getAttribute('aria-label')).toBe('Loop');
});
