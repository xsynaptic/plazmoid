import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { fixtureSeconds } from '#e2e/constants.ts';

const run = promisify(execFile);

const fixturesDirectory = path.join(import.meta.dirname, '.fixtures');

// Real music, not a synthetic tone, which has given a false positive through Safari automation before
// Short starts 30 s into long's stretch, so a crossing between them changes what plays
const cuts = [
	{ name: 'long.mp4', seconds: fixtureSeconds.long, startSeconds: 600 },
	{ name: 'short.mp4', seconds: fixtureSeconds.short, startSeconds: 630 },
] as const;

// WebKit has no output mute and a zero volume exempts it from autoplay policy, so the file itself is quiet
const attenuationDb = -60;

const names = [...cuts.map(({ name }) => name), 'art.png'];

const stampPath = path.join(fixturesDirectory, 'cut.json');
const stamp = JSON.stringify({ attenuationDb, cuts });

async function cutArtwork(): Promise<void> {
	await run('ffmpeg', [
		'-loglevel',
		'error',
		'-y',
		'-f',
		'lavfi',
		'-i',
		'color=c=0x262626:s=512x512',
		'-frames:v',
		'1',
		path.join(fixturesDirectory, 'art.png'),
	]);
}

async function cutAudio(
	source: string,
	{ name, seconds, startSeconds }: (typeof cuts)[number],
): Promise<void> {
	await run('ffmpeg', [
		'-loglevel',
		'error',
		'-y',
		'-ss',
		String(startSeconds),
		'-i',
		source,
		'-t',
		String(seconds),
		'-vn',
		'-af',
		`volume=${String(attenuationDb)}dB`,
		'-c:a',
		'libopus',
		'-b:a',
		'128k',
		'-movflags',
		'+faststart',
		'-fflags',
		'+bitexact',
		'-flags:a',
		'+bitexact',
		path.join(fixturesDirectory, name),
	]);
}

async function cutFixtures(sourceArgument: string | undefined): Promise<void> {
	// No audio is committed, so a contributor or CI names its own long track, or a folder of them
	if (sourceArgument === undefined) {
		throw new Error(
			'No fixture source; pass an audio file or folder as the argument, or set PZM_FIXTURE_SOURCE',
		);
	}

	const source = await resolveSource(sourceArgument);

	await mkdir(fixturesDirectory, { recursive: true });
	await Promise.all([...cuts.map((cut) => cutAudio(source, cut)), cutArtwork()]);
	await writeFile(stampPath, stamp);
	console.log(`Cut ${names.join(', ')} from ${path.basename(source)}`);
}

async function resolveSource(source: string): Promise<string> {
	const stats = await stat(source);
	if (stats.isFile()) return source;

	const renditions = await readdir(source);
	const [first] = renditions
		.filter((name) => name.endsWith('.mp4'))
		.toSorted((left, right) => left.localeCompare(right));
	if (first === undefined) throw new Error(`No .mp4 in ${source}`);

	return path.join(source, first);
}

async function isCutCurrent(): Promise<boolean> {
	if (names.some((name) => !existsSync(path.join(fixturesDirectory, name)))) return false;
	if (!existsSync(stampPath)) return false;

	return (await readFile(stampPath, 'utf8')) === stamp;
}

if (!(await isCutCurrent())) {
	await cutFixtures(process.argv[2] ?? process.env.PZM_FIXTURE_SOURCE);
}
