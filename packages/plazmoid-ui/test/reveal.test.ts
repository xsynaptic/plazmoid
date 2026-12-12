import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Reveal } from '#elements/reveal.ts';

import { createReveal } from '#elements/reveal.ts';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

function mountReveal(): { log: Array<string>; reveal: Reveal } {
	const element = document.createElement('div');
	const log: Array<string> = [];
	const reveal = createReveal(element, element, {
		changed: () => {
			log.push('changed');
		},
		toggleState: (state, isOn) => {
			log.push(`${state} ${String(isOn)}`);
		},
	});

	element.addEventListener('pzm-reveal', () => {
		log.push('event');
	});

	return { log, reveal };
}

test('a key reveal flips once, and lapses a second after the last press', () => {
	const { log, reveal } = mountReveal();

	reveal.revealKeys();
	vi.advanceTimersByTime(600);
	reveal.revealKeys();
	vi.advanceTimersByTime(999);
	expect(log).toEqual(['revealed true', 'event']);

	vi.advanceTimersByTime(1);
	expect(reveal.isRevealed).toBe(false);
	expect(log.slice(2)).toEqual(['revealed false', 'changed', 'event']);
});

test('concealing keys stops the lapse, and says nothing when no key had revealed', () => {
	const { log, reveal } = mountReveal();

	reveal.concealKeys();
	expect(log).toEqual([]);

	reveal.revealKeys();
	reveal.concealKeys();
	vi.runAllTimers();
	expect(log).toEqual(['revealed true', 'event', 'revealed false', 'changed', 'event']);
});

test('a held press reveals after 250ms, and its engagement after that changes nothing', () => {
	const { log, reveal } = mountReveal();

	reveal.press();
	vi.advanceTimersByTime(249);
	expect(log).toEqual([]);

	vi.advanceTimersByTime(1);
	expect(log).toEqual(['revealed true', 'changed', 'event']);

	reveal.engage(true);
	expect(log).toHaveLength(3);
});

test('a press that engages reveals at once and its wait never fires', () => {
	const { log, reveal } = mountReveal();

	reveal.press();
	reveal.engage(true);
	expect(log).toEqual(['revealed true', 'changed', 'event']);

	reveal.engage(false);
	vi.runAllTimers();
	expect(reveal.isRevealed).toBe(false);

	log.length = 0;
	reveal.engage(true);
	expect(log).toEqual(['revealed true', 'changed', 'event']);
});

test('a release before the wait reveals nothing, and still says it changed', () => {
	const { log, reveal } = mountReveal();

	reveal.press();
	reveal.release();
	vi.runAllTimers();

	expect(log).toEqual(['changed']);
});

test('a press and release under a key reveal leave it up for its own second', () => {
	const { log, reveal } = mountReveal();

	reveal.revealKeys();
	log.length = 0;
	reveal.press();
	reveal.engage(true);
	reveal.release();
	expect(reveal.isRevealed).toBe(true);
	expect(log).not.toContain('event');

	vi.advanceTimersByTime(1000);
	expect(reveal.isRevealed).toBe(false);
});

test('a pointer that comes back after its press is over reveals nothing', () => {
	const { log, reveal } = mountReveal();

	reveal.press();
	reveal.engage(false);
	reveal.release();
	log.length = 0;
	reveal.engage(true);

	expect(reveal.isRevealed).toBe(false);
	expect(log).toEqual([]);
});
