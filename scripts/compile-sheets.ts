import autoprefixer from 'autoprefixer';
import { glob, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import postcss from 'postcss';
import postcssNesting from 'postcss-nesting';

const floor = ['chrome 111', 'safari 16.4', 'ios_saf 16.4', 'firefox 128'];

const [distArgument] = process.argv.slice(2);

if (distArgument === undefined) throw new Error('Usage: compile-sheets.ts <dist folder>');

// Native nesting needs Chrome 112 and Safari 16.5; unprefixed masks need Chrome 120, and `user-select` a prefix in Safari
const dist = path.resolve(distArgument);
const processor = postcss([postcssNesting(), autoprefixer({ overrideBrowserslist: floor })]);
const sheets = glob('**/*.css', { cwd: dist });

for await (const sheet of sheets) {
	const sheetPath = path.join(dist, sheet);
	const compiled = await processor.process(await readFile(sheetPath, 'utf8'), { from: sheetPath });

	await writeFile(sheetPath, compiled.css);
}
