import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { fixtureSeconds } from './constants.ts';

const run = promisify(execFile);

const fixturesDirectory = path.join(import.meta.dirname, '.fixtures');

const sampleRate = 48_000;

// A steady tone has given a false positive through Safari automation, so the signal changes every beat: notes, a bass line and a hat
const beat = 'mod(t,0.25)';
const note = `220*pow(2,mod(floor(t*4)*7+floor(t/2)*5,12)/12)`;
const bass = `55*pow(2,mod(floor(t/2)*5,12)/12)`;
function channel(detune: number): string {
	const lead = `(sin(2*PI*${note}*${String(detune)}*t)+0.5*sin(3*PI*${note}*t))*exp(-8*${beat})`;
	const low = `sin(2*PI*${bass}*t)*(0.6+0.4*exp(-4*mod(t,0.5)))`;
	const hat = `(2*random(0)-1)*exp(-40*mod(t+0.125,0.25))`;

	return `0.3*${lead}+0.3*${low}+0.1*${hat}`;
}

const signal = `${channel(1)}|${channel(1.003)}`;

// Short starts 30 s into long's stretch, so a crossing between them changes what plays
const clips = [
	{ name: 'long.mp4', seconds: fixtureSeconds.long, startSeconds: 0 },
	{ name: 'short.mp4', seconds: fixtureSeconds.short, startSeconds: 30 },
] as const;

// WebKit has no output mute and a zero volume exempts it from autoplay policy, so the file itself is quiet
const attenuationDb = -60;

const names = [...clips.map(({ name }) => name), 'art.png'];

const stampPath = path.join(fixturesDirectory, 'fixtures.json');
const stamp = JSON.stringify({ attenuationDb, clips, signal });

async function makeArtwork(): Promise<void> {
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

async function makeAudio({ name, seconds, startSeconds }: (typeof clips)[number]): Promise<void> {
	await run('ffmpeg', [
		'-loglevel',
		'error',
		'-y',
		'-f',
		'lavfi',
		'-i',
		`aevalsrc=exprs='${signal}':s=${String(sampleRate)}:d=${String(startSeconds + seconds)}`,
		'-ss',
		String(startSeconds),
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

async function isCurrent(): Promise<boolean> {
	if (names.some((name) => !existsSync(path.join(fixturesDirectory, name)))) return false;
	if (!existsSync(stampPath)) return false;

	return (await readFile(stampPath, 'utf8')) === stamp;
}

if (!(await isCurrent())) {
	await mkdir(fixturesDirectory, { recursive: true });
	await Promise.all([...clips.map((clip) => makeAudio(clip)), makeArtwork()]);
	await writeFile(stampPath, stamp);
	console.log(`Made ${names.join(', ')}`);
}
