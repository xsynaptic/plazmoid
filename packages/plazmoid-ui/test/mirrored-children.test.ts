import { expect, test, vi } from 'vitest';

import '#define/button.ts';
import '#define/dial.ts';
import '#define/meter.ts';
import '#define/number.ts';
import '#define/segmented.ts';
import '#define/ticker.ts';

import { nextTask } from './helpers.ts';

function mirrorWarnings(warn: { mock: { calls: Array<Array<unknown>> } }): Array<string> {
	return warn.mock.calls
		.map(([message]) => String(message))
		.filter((message) => message.includes('copies its children'));
}

function childWarnings(warn: { mock: { calls: Array<Array<unknown>> } }): Array<string> {
	return warn.mock.calls
		.map(([message]) => String(message))
		.filter((message) => message.includes('only the children it documents'));
}

// Each warning fires once per class, so the quiet cases run before the one that spends it
test('a button holding an icon and text stays quiet', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML = '<pzm-button><svg><path d="M0 0h8"></path></svg>Play</pzm-button>';
	await nextTask();

	expect(document.querySelector('.pzm-button-cap svg')).not.toBeNull();
	expect(mirrorWarnings(warn)).toEqual([]);
	warn.mockRestore();
});

test('blank text, comments, scale marks and an LED on a dial stay quiet', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML = `
		<pzm-dial>
			<!-- the scale -->
			<span class="pzm-led"></span>
			<span data-pzm-value="50">Mid</span>
		</pzm-dial>
		<pzm-meter>
			<!-- nothing -->
		</pzm-meter>
	`;
	await nextTask();

	expect(childWarnings(warn)).toEqual([]);
	warn.mockRestore();
});

test('a link in a dial child that is not a scale mark is reported as undocumented, not as mirrored', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML =
		'<pzm-dial><span><a href="#help">Help</a></span><span data-pzm-value="50">Mid</span></pzm-dial>';
	await nextTask();

	expect(document.querySelectorAll('pzm-dial a')).toHaveLength(1);
	expect(mirrorWarnings(warn)).toEqual([]);
	expect(childWarnings(warn)).toEqual([
		'<pzm-dial> uses only the children it documents, so the <span> inside it is unsupported',
	]);
	warn.mockRestore();
});

test('an LED on a segmented control warns, since only a dial or slider documents one', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML =
		'<pzm-segmented><span data-pzm-value="a">A</span><span class="pzm-led"></span></pzm-segmented>';
	await nextTask();

	expect(childWarnings(warn)).toHaveLength(1);
	expect(childWarnings(warn)[0]).toContain('<pzm-segmented>');
	warn.mockRestore();
});

test('text inside a meter warns once across two instances', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML = '<pzm-meter>Level</pzm-meter><pzm-meter>Level</pzm-meter>';
	await nextTask();

	expect(childWarnings(warn)).toEqual([
		'<pzm-meter> uses only the children it documents, so the text inside it is unsupported',
	]);
	warn.mockRestore();
});

test('a child appended to a number box after it connects warns', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML = '<pzm-number></pzm-number>';
	await nextTask();
	expect(childWarnings(warn)).toEqual([]);

	document.querySelector('pzm-number')?.append(document.createElement('label'));
	await nextTask();

	expect(childWarnings(warn)).toHaveLength(1);
	expect(childWarnings(warn)[0]).toContain('<label>');
	warn.mockRestore();
});

test('a link inside a button warns once across two instances, naming both tags', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();
	const button = '<pzm-button><span><a href="#more">More</a></span></pzm-button>';

	document.body.innerHTML = button + button;
	await nextTask();

	const messages = mirrorWarnings(warn);

	expect(messages).toHaveLength(1);
	expect(messages[0]).toContain('<pzm-button>');
	expect(messages[0]).toContain('<a>');
	warn.mockRestore();
});

test('a ticker accepts a link, and still warns on a custom element', async () => {
	const warn = vi.spyOn(console, 'warn').mockReturnValue();

	document.body.innerHTML = '<pzm-ticker>Out now: <a href="/release/">the album</a></pzm-ticker>';
	await nextTask();

	expect(document.querySelector('.pzm-ticker-tape a')).not.toBeNull();
	expect(mirrorWarnings(warn)).toEqual([]);

	document.body.innerHTML = '<pzm-ticker><x-chip>New</x-chip></pzm-ticker>';
	await nextTask();

	expect(mirrorWarnings(warn)).toHaveLength(1);
	expect(mirrorWarnings(warn)[0]).toContain('<pzm-ticker>');
	expect(mirrorWarnings(warn)[0]).toContain('<x-chip>');
	warn.mockRestore();
});
