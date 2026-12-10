import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const stylesDirectory = path.join(import.meta.dirname, 'styles');

const stockSheets = ['icons.css', 'theme.css'].map((name) =>
	readFileSync(path.join(import.meta.dirname, name), 'utf8'),
);

// The player sets its own tokens only here; elsewhere a declaration restates one for a narrower scope
const derivedSheet = readFileSync(path.join(stylesDirectory, 'tokens.css'), 'utf8');

const sheets = readdirSync(stylesDirectory)
	.filter((name) => name.endsWith('.css'))
	.map((name) => readFileSync(path.join(stylesDirectory, name), 'utf8'));

function declared(css: string): Array<string> {
	return names(css, /(--pzm-[\da-z-]+)\s*:/g);
}

function names(css: string, pattern: RegExp): Array<string> {
	return Array.from(css.matchAll(pattern), ([, name = '']) => name);
}

function across(collect: (sheet: string) => Array<string>): Set<string> {
	return new Set(sheets.flatMap((sheet) => collect(sheet)));
}

const stockTokens = new Set(stockSheets.flatMap((sheet) => declared(sheet)));

const libraryStyles = path.dirname(
	createRequire(import.meta.url).resolve('@xsynaptic/plazmoid-ui/controls.css'),
);

const librarySheets = readdirSync(libraryStyles, { recursive: true })
	.map(String)
	.filter((name) => name.endsWith('.css'))
	.map((name) => readFileSync(path.join(libraryStyles, name), 'utf8'));

// plazmoid-ui's tokens share the `pzm` prefix, so a library token the player sets next to where it reads it needs no stock default
const libraryTokens = new Set(
	librarySheets.flatMap((sheet) => names(sheet, /var\(\s*(--pzm-[\da-z-]+)/g)),
);

const libraryDefaults = new Set(
	librarySheets.flatMap((sheet) =>
		Array.from(
			sheet.matchAll(/var\(\s*(--pzm-[\da-z-]+)\s*,\s*([^()]+?)\s*\)/g),
			([, name = '', value = '']) => `${name}: ${value}`,
		),
	),
);

const playerRead = across((sheet) => names(sheet, /var\((--pzm-[\da-z-]+)\)/g));

describe('the stock sheets', () => {
	test('define every token the player reads that the player does not derive itself', () => {
		const derived = new Set(declared(derivedSheet));
		const playerDeclared = across((sheet) => declared(sheet));
		const missing = [...playerRead].filter(
			(name) =>
				!stockTokens.has(name) &&
				!derived.has(name) &&
				!(libraryTokens.has(name) && playerDeclared.has(name)),
		);

		expect(missing).toStrictEqual([]);
	});

	test("restate no plazmoid-ui default, since one set on `pzm-root` shadows a host's value set above it", () => {
		const restated = stockSheets.flatMap((sheet) =>
			Array.from(
				sheet.matchAll(/(--pzm-[\da-z-]+)\s*:\s*([^;]+?)\s*;/g),
				([, name = '', value = '']) => ({ name, value }),
			),
		);

		expect(
			restated
				.filter(
					({ name, value }) => !playerRead.has(name) && libraryDefaults.has(`${name}: ${value}`),
				)
				.map(({ name }) => name),
		).toStrictEqual([]);
	});

	test('are read without fallbacks, so a token left out shows rather than falls back to ours', () => {
		const fallbacks = across((sheet) => names(sheet, /var\((--pzm-[\da-z-]+),/g));

		expect([...fallbacks].filter((name) => stockTokens.has(name))).toStrictEqual([]);
	});
});
