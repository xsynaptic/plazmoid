import { setImmediate } from 'node:timers/promises';
import { afterAll, afterEach } from 'vitest';

const methods = ['error', 'warn'] as const;

interface RealConsole {
	error: typeof console.error;
	warn: typeof console.warn;
}

// A shared worker reruns setup for every test file, so each run wraps the original methods
const realKey = Symbol.for('pzm-real-console');
const holder = console as Console & { [realKey]?: RealConsole };
const real = holder[realKey] ?? { error: console.error, warn: console.warn };

holder[realKey] = real;

const unasserted: Array<string> = [];

for (const method of methods) {
	console[method] = (...data: Array<unknown>) => {
		unasserted.push(`console.${method}: ${data.map(String).join(' ')}`);
		real[method](...data);
	};
}

async function failOnUnasserted(): Promise<void> {
	// happy-dom runs frame callbacks as Node immediates, so this charges a warning a frame late to the test that caused it
	await setImmediate();
	await setImmediate();

	const messages = unasserted.splice(0);
	if (messages.length === 0) return;

	throw new Error(`Unasserted console output:\n${messages.join('\n')}`);
}

afterEach(failOnUnasserted);
afterAll(failOnUnasserted);
