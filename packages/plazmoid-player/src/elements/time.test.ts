import { getByRole } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { defaultLabels } from '#labels.ts';
import { mount, sampleTrack } from '#test/mount.ts';

afterEach(() => {
	document.body.replaceChildren();
});

describe('<pzm-time>', () => {
	test('reads --:--, disabled, until the duration is known', () => {
		const { fake, part, store } = mount('pzm-time');
		const clock = getByRole(part, 'button', { name: defaultLabels.toggleTimeMode });

		expect(clock.textContent).toBe('--:--');
		expect(clock.hasAttribute('disabled')).toBe(true);

		store.getState().playQueue([sampleTrack('a')], 'a');
		fake.callbacks.current?.onTime(64);

		expect(clock.textContent).toBe('--:--');

		fake.callbacks.current?.onDuration(180);

		expect(clock.textContent).toBe('1:04');
		expect(clock.hasAttribute('disabled')).toBe(false);
	});

	test('flips between elapsed and remaining', () => {
		const { fake, part, store } = mount('pzm-time');

		store.getState().playQueue([sampleTrack('a', { durationMs: 180_000 })], 'a');
		fake.callbacks.current?.onTime(64);

		const clock = getByRole(part, 'button', { name: defaultLabels.toggleTimeMode });

		expect(clock.textContent).toBe('1:04');
		expect(clock.getAttribute('aria-pressed')).toBe('false');

		clock.click();

		expect(clock.textContent).toBe('−1:56');
		expect(clock.dataset.mode).toBe('remaining');
		expect(clock.getAttribute('aria-pressed')).toBe('true');
	});

	test("writes with the root's clock format, in remaining time too", () => {
		const { fake, part, store } = mount('pzm-time', {
			root: { formatClock: (seconds: number) => `<${String(Math.trunc(seconds))}>` },
		});

		store.getState().playQueue([sampleTrack('a', { durationMs: 180_000 })], 'a');
		fake.callbacks.current?.onTime(64);

		const clock = getByRole(part, 'button', { name: defaultLabels.toggleTimeMode });

		expect(clock.textContent).toBe('<64>');

		clock.click();

		expect(clock.textContent).toBe('<-116>');
	});

	test('writes the stock clock and reports the error when the clock format throws', () => {
		const failure = new Error('format');
		const reportError = vi.fn();

		vi.stubGlobal('reportError', reportError);

		const { fake, part, store } = mount('pzm-time', {
			root: {
				formatClock: () => {
					throw failure;
				},
			},
		});

		store.getState().playQueue([sampleTrack('a', { durationMs: 180_000 })], 'a');
		fake.callbacks.current?.onTime(64);

		expect(getByRole(part, 'button', { name: defaultLabels.toggleTimeMode }).textContent).toBe(
			'1:04',
		);
		expect(reportError).toHaveBeenCalledWith(failure);
	});
});
