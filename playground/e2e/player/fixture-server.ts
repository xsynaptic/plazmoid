import type { IncomingMessage, ServerResponse } from 'node:http';

import { validateWavedata } from '@xsynaptic/plazmoid-wavedata';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

import { fixturePort, fixtureSeconds } from './constants.ts';
import { writeFixtureWavedata } from './fixture-wavedata.ts';

interface LoggedRequest {
	path: string;
	status: number;
}

const fixturesDirectory = path.join(import.meta.dirname, '.fixtures');

// Lowercase, as a file server labels the stream; only the probe needs the capital
const contentTypes: Record<string, string> = {
	'.mp4': 'audio/mp4; codecs="opus"',
	'.png': 'image/png',
};

const garbage = randomBytes(256 * 1024);

const wavedata = new Map(
	Object.entries(fixtureSeconds).map(([trackId, seconds]) => {
		const { file } = writeFixtureWavedata(seconds);
		const problems = validateWavedata(file);

		if (problems.length > 0) {
			throw new Error(`The ${trackId} fixture wavedata is invalid: ${problems.join('; ')}`);
		}

		return [`${trackId}.wavedata`, Buffer.from(file.buffer, file.byteOffset, file.byteLength)];
	}),
);

// Per page run, so parallel tests read only their own requests
const requestLog = new Map<string, Array<LoggedRequest>>();
const flakyRuns = new Set<string>();
const stalledRuns = new Set<string>();

function contentType(name: string): string {
	return contentTypes[path.extname(name)] ?? 'application/octet-stream';
}

function logRequest(run: string, entry: LoggedRequest): void {
	const entries = requestLog.get(run) ?? [];

	entries.push(entry);
	requestLog.set(run, entries);
}

// One range from a start, the only shape a media element asks for; `undefined` is unsatisfiable
function parseRange(header: string, size: number): undefined | { end: number; start: number } {
	const match = /^bytes=(\d+)-(\d*)$/.exec(header);
	if (!match) return undefined;

	const [, startText = '', endText = ''] = match;
	const start = Number(startText);
	const end = endText === '' ? size - 1 : Math.min(Number(endText), size - 1);

	return start > end ? undefined : { end, start };
}

// Resolves to `undefined` for a request that is never answered
async function respond(
	request: IncomingMessage,
	response: ServerResponse,
	url: URL,
): Promise<number | undefined> {
	const [, behaviour, name = ''] = url.pathname.split('/', 3);
	const run = url.searchParams.get('run') ?? '';

	switch (behaviour) {
		case 'audio': {
			return sendFile(request, response, name);
		}
		case 'flaky': {
			if (flakyRuns.has(`${run}/${name}`)) return sendFile(request, response, name);

			flakyRuns.add(`${run}/${name}`);
			response.writeHead(404).end();
			return 404;
		}
		case 'garbage': {
			return sendBody(request, response, { body: garbage, type: contentType(name) });
		}
		case 'hang': {
			return undefined;
		}
		case 'log': {
			response
				.writeHead(200, { 'content-type': 'application/json' })
				.end(JSON.stringify(requestLog.get(run) ?? []));
			return 200;
		}
		case 'stalled': {
			if (stalledRuns.has(`${run}/${name}`)) return sendFile(request, response, name);

			stalledRuns.add(`${run}/${name}`);
			return undefined;
		}
		case 'wavedata': {
			const body = wavedata.get(name);

			if (body === undefined) {
				response.writeHead(404).end();
				return 404;
			}

			return sendBody(request, response, { body, type: contentType(name) });
		}
		default: {
			response.writeHead(404).end();
			return 404;
		}
	}
}

function sendBody(
	request: IncomingMessage,
	response: ServerResponse,
	{ body, type }: { body: Buffer; type: string },
): number {
	response.setHeader('accept-ranges', 'bytes');
	response.setHeader('content-type', type);

	const header = request.headers.range;

	if (header === undefined) {
		response.writeHead(200, { 'content-length': body.length }).end(body);
		return 200;
	}

	const range = parseRange(header, body.length);

	if (range === undefined) {
		response.writeHead(416, { 'content-range': `bytes */${String(body.length)}` }).end();
		return 416;
	}

	response
		.writeHead(206, {
			'content-length': range.end - range.start + 1,
			'content-range': `bytes ${String(range.start)}-${String(range.end)}/${String(body.length)}`,
		})
		.end(body.subarray(range.start, range.end + 1));

	return 206;
}

async function sendFile(
	request: IncomingMessage,
	response: ServerResponse,
	name: string,
): Promise<number> {
	try {
		const body = await readFile(path.join(fixturesDirectory, path.basename(name)));

		return sendBody(request, response, { body, type: contentType(name) });
	} catch {
		response.writeHead(404).end();
		return 404;
	}
}

const server = createServer((request, response) => {
	const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
	const run = url.searchParams.get('run');

	response.setHeader('access-control-allow-origin', '*');
	// A `fetch` for a chunk's range is preflighted, which a media element's never is
	response.setHeader('access-control-allow-headers', 'range');

	void respond(request, response, url).then((status = 0) => {
		if (run === null || url.pathname === '/log') return;

		logRequest(run, { path: url.pathname, status });
	});
});

const port = Number(process.argv[2] ?? fixturePort);

server.on('error', (error) => {
	throw new Error(`The fixture server could not listen on port ${String(port)}`, { cause: error });
});
// Fires only when a parent spawned this with an IPC channel, and also when that parent is killed outright
process.on('disconnect', () => process.exit());
server.listen(port);
