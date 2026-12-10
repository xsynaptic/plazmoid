import { expect, test } from 'vitest';

import { stripRepeat } from '#lib/waveform-scene.ts';

test('hardness repeats each colour more as it nears 1, never past the pixels a group covers', () => {
	expect(stripRepeat(0, 14)).toBe(1);
	expect(stripRepeat(0.5, 14)).toBe(2);
	expect(stripRepeat(0.9, 14)).toBe(10);
	expect(stripRepeat(0.95, 14)).toBe(14);
	expect(stripRepeat(0.9, 0.7)).toBe(1);
	expect(stripRepeat(1, 14)).toBe(1);
});
