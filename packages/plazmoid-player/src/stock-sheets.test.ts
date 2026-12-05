import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const stylesDirectory = path.join(import.meta.dirname, 'styles');

const stockSheets = ['icons.css', 'theme.css'].map((name) =>
	readFileSync(path.join(import.meta.dirname, name), 'utf8'),
);

// Only this sheet derives tokens; a scoped restatement elsewhere reads its input rather than deriving it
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

describe('the stock sheets', () => {
	test('define every token the player reads that the player does not derive itself', () => {
		const derived = new Set(declared(derivedSheet));
		const required = across((sheet) => names(sheet, /var\((--pzm-[\da-z-]+)\)/g));
		const missing = [...required].filter((name) => !stockTokens.has(name) && !derived.has(name));

		expect(missing).toStrictEqual([]);
	});

	test('are read without fallbacks, so a token left out shows rather than falls back to ours', () => {
		const fallbacks = across((sheet) => names(sheet, /var\((--pzm-[\da-z-]+),/g));

		expect([...fallbacks].filter((name) => stockTokens.has(name))).toStrictEqual([]);
	});
});
