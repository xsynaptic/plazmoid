import { paintedLine } from '../paint-probe.ts';
import { regions } from './surfaces.ts';
import { expect, test } from './test.ts';

test('a texture colour paints the bar from its bottom-left corner', async ({ harness, page }) => {
	const { bar } = regions(page);

	await harness.open();
	await bar.evaluate((element) => {
		element.style.setProperty('--pzm-texture', 'rgb(255 0 0)');
		element.style.setProperty('--pzm-texture-image', 'linear-gradient(#000, #000)');
	});

	const { pixels } = await paintedLine(bar, 'y', 0);
	const [red = 0, green = 255] = pixels.at(-2) ?? [];

	expect(red).toBeGreaterThan(200);
	expect(green).toBeLessThan(60);
});
