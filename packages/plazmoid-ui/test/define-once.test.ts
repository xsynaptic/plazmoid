import { afterEach, expect, test, vi } from 'vitest';

import { defineOnce } from '#elements/define-once.ts';

afterEach(() => {
	vi.restoreAllMocks();
});

test('defining the same class twice stays silent', () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();
	class Same extends HTMLElement {}

	defineOnce('pzm-test-same', Same);
	defineOnce('pzm-test-same', Same);

	expect(customElements.get('pzm-test-same')).toBe(Same);
	expect(warn).not.toHaveBeenCalled();
});

test('a second copy of a class keeps the first registration and warns', () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();
	class First extends HTMLElement {}
	class Second extends HTMLElement {}

	defineOnce('pzm-test-copy', First);
	defineOnce('pzm-test-copy', Second);

	expect(customElements.get('pzm-test-copy')).toBe(First);
	expect(warn).toHaveBeenCalledOnce();
	expect(warn.mock.calls[0]?.[0]).toContain('<pzm-test-copy>');
});
