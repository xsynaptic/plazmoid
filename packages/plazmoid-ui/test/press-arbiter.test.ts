import { fc, test } from '@fast-check/vitest';
import { afterEach, describe, expect, vi } from 'vitest';

import type { PressArbiter, PressOwner } from '#lib/press-arbiter.ts';

import { letGo } from '#lib/let-go.ts';
import { bindPresses } from '#lib/press-arbiter.ts';

import { pointerAt } from './helpers.ts';

interface Bound {
	arbiter: PressArbiter;
	child: HTMLElement;
	connection: AbortController;
	log: Array<string>;
	owners: Record<'first' | 'part' | 'second', PressOwner<string>>;
	target: HTMLElement;
}

interface Setup {
	admit?: (event: PointerEvent) => boolean;
	declines?: ReadonlyArray<string>;
	isCaptureLate?: boolean;
	secondPress?: 'abandon';
}

function bindOwners(setup: Setup = {}): Bound {
	const { admit, declines = [], ...options } = setup;
	const target = document.createElement('div');
	const child = document.createElement('span');
	const connection = new AbortController();
	const log: Array<string> = [];
	const note = (entry: string): void => {
		log.push(entry);
	};
	const owner = (name: string): PressOwner<string> => ({
		...options,
		cancel: (press, by) => {
			note(`${press} cancel ${by}`);
		},
		grab: () => {
			log.push(`${name} grab`);

			return declines.includes(name) ? undefined : name;
		},
		lift: (press) => {
			note(`${press} lift`);
		},
		move: (press) => {
			note(`${press} move`);
		},
		release: (press) => {
			note(`${press} release`);
		},
		start: (press) => {
			note(`${press} start`);
		},
	});
	const owners = {
		first: owner('first'),
		part: { ...owner('part'), owns: (event: PointerEvent) => event.target === child },
		second: owner('second'),
	};

	target.append(child);
	document.body.append(target);

	const arbiter = bindPresses(
		target,
		{ ...(admit ? { admit } : {}), owners: [owners.first, owners.part, owners.second] },
		connection.signal,
	);

	return { arbiter, child, connection, log, owners, target };
}

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

describe('deciding a press', () => {
	test('a part takes its own press ahead of a body owner listed before it', () => {
		const { child, log } = bindOwners();

		pointerAt(child, 'pointerdown');

		expect(log).toEqual(['part grab', 'part start']);
	});

	test('a part that declines its own press leaves nothing for the body owners', () => {
		const { child, log } = bindOwners({ declines: ['part'] });

		pointerAt(child, 'pointerdown');
		pointerAt(child, 'pointerup');

		expect(log).toEqual(['part grab']);
	});

	test('body owners are asked in order, and the first to take the press has it', () => {
		const { arbiter, log, owners, target } = bindOwners({ declines: ['first'] });

		pointerAt(target, 'pointerdown');

		expect(log).toEqual(['first grab', 'second grab', 'second start']);
		expect(arbiter.current(owners.second)).toBe('second');
		expect(arbiter.current(owners.first)).toBeUndefined();
	});

	test('admit is asked once a press on the body, never on a part, and can refuse', () => {
		const isAdmitted = vi.fn(() => true);
		const { child, log, target } = bindOwners({ admit: isAdmitted, declines: ['first'] });

		pointerAt(target, 'pointerdown');
		pointerAt(target, 'pointerup');
		expect(isAdmitted).toHaveBeenCalledOnce();

		pointerAt(child, 'pointerdown');
		pointerAt(child, 'pointerup');
		expect(isAdmitted).toHaveBeenCalledOnce();

		log.length = 0;
		isAdmitted.mockReturnValue(false);
		pointerAt(target, 'pointerdown');
		expect(log).toEqual([]);
	});

	test('a secondary button starts nothing and leaves a held press alone', () => {
		const { log, target } = bindOwners();

		pointerAt(target, 'pointerdown', { button: 2 });
		expect(log).toEqual([]);

		pointerAt(target, 'pointerdown');
		log.length = 0;
		pointerAt(target, 'pointerdown', { button: 2 });
		expect(log).toEqual([]);
	});
});

describe('a second press', () => {
	test('from another pointer starts nothing, and that pointer moves nothing', () => {
		const { log, target } = bindOwners();

		pointerAt(target, 'pointerdown');
		log.length = 0;
		pointerAt(target, 'pointerdown', { pointerId: 2 });
		pointerAt(target, 'pointermove', { pointerId: 2 });
		pointerAt(target, 'pointerup', { pointerId: 2 });
		expect(log).toEqual([]);

		pointerAt(target, 'pointermove');
		expect(log).toEqual(['first move']);
	});

	test('from another pointer abandons the held one under abandon, and starts nothing itself', () => {
		const { log, target } = bindOwners({ secondPress: 'abandon' });

		pointerAt(target, 'pointerdown');
		log.length = 0;
		pointerAt(target, 'pointerdown', { pointerId: 2 });
		pointerAt(target, 'pointermove', { pointerId: 2 });

		expect(log).toEqual(['first cancel abandon', 'first release']);
	});

	test('from the same pointer lets the held one go, then is decided afresh', () => {
		const { child, log, target } = bindOwners();

		pointerAt(target, 'pointerdown');
		log.length = 0;
		pointerAt(child, 'pointerdown');

		expect(log).toEqual(['first release', 'part grab', 'part start']);
	});
});

describe('the end of a press', () => {
	test.each<[string, (bound: Bound) => void, Array<string>]>([
		[
			'a lift releases, then lifts',
			({ target }) => {
				pointerAt(target, 'pointerup');
			},
			['first release', 'first lift'],
		],
		[
			'a cancel cancels, then releases',
			({ target }) => {
				pointerAt(target, 'pointercancel');
			},
			['first cancel pointer', 'first release'],
		],
		[
			'abandoning cancels, then releases',
			({ arbiter }) => {
				arbiter.abandon();
			},
			['first cancel abandon', 'first release'],
		],
		[
			'losing the capture releases',
			({ target }) => {
				pointerAt(target, 'lostpointercapture');
			},
			['first release'],
		],
		[
			'ending it releases',
			({ arbiter }) => {
				arbiter.end();
			},
			['first release'],
		],
		[
			'a disconnect releases',
			({ connection }) => {
				connection.abort();
			},
			['first release'],
		],
		[
			'a same-task reinsert releases',
			({ connection }) => {
				letGo(connection.signal);
			},
			['first release'],
		],
	])('%s, once', (_case, finish, expected) => {
		const bound = bindOwners();
		const { arbiter, log, owners, target } = bound;

		pointerAt(target, 'pointerdown');
		log.length = 0;
		finish(bound);
		pointerAt(target, 'lostpointercapture');
		pointerAt(target, 'pointerup');
		arbiter.end();

		expect(log).toEqual(expected);
		expect(arbiter.current(owners.first)).toBeUndefined();
	});

	test('a release that ends the press again, as a `change` listener disabling the control does, runs once', () => {
		const target = document.createElement('div');
		const release = vi.fn(() => {
			arbiter.end();
		});
		const owner: PressOwner<string> = { grab: () => 'press', release };
		const arbiter = bindPresses(target, { owners: [owner] }, new AbortController().signal);

		pointerAt(target, 'pointerdown');
		pointerAt(target, 'pointerup');

		expect(release).toHaveBeenCalledOnce();
	});
});

test('the press is captured and registered before it starts, so a start can end it', () => {
	const target = document.createElement('div');
	const log: Array<string> = [];
	const note = (entry: string): void => {
		log.push(entry);
	};
	const owner: PressOwner<string> = {
		grab: () => 'press',
		release: () => {
			note('release');
		},
		start: () => {
			log.push(`start ${String(arbiter.current(owner))}`);
			arbiter.end();
		},
	};
	const arbiter = bindPresses(target, { owners: [owner] }, new AbortController().signal);

	vi.spyOn(target, 'setPointerCapture').mockImplementation(() => {
		note('capture');
	});
	pointerAt(target, 'pointerdown');

	expect(log).toEqual(['capture', 'start press', 'release']);
	expect(arbiter.current(owner)).toBeUndefined();
});

test('a pointer that could not be captured keeps its press when it leaves', () => {
	const { log, target } = bindOwners();

	vi.spyOn(target, 'hasPointerCapture').mockReturnValue(false);
	pointerAt(target, 'pointerdown');
	log.length = 0;
	pointerAt(target, 'pointerleave');
	pointerAt(target, 'pointermove');

	expect(log).toEqual(['first move']);
});

describe('a late capture', () => {
	test('leaves the capture to the owner, and a pointer that leaves uncaptured lets go', () => {
		const { log, target } = bindOwners({ isCaptureLate: true });
		const capture = vi.spyOn(target, 'setPointerCapture');
		const hasCapture = vi.spyOn(target, 'hasPointerCapture').mockReturnValue(true);

		pointerAt(target, 'pointerdown');
		expect(capture).not.toHaveBeenCalled();

		log.length = 0;
		pointerAt(target, 'pointerleave');
		expect(log).toEqual([]);

		hasCapture.mockReturnValue(false);
		pointerAt(target, 'pointerleave');
		expect(log).toEqual(['first release']);
	});

	test('carries on when a child loses the touch it had captured by itself', () => {
		const { child, log, target } = bindOwners({ isCaptureLate: true });

		pointerAt(target, 'pointerdown');
		log.length = 0;
		pointerAt(child, 'lostpointercapture');
		expect(log).toEqual([]);

		pointerAt(target, 'lostpointercapture');
		expect(log).toEqual(['first release']);
	});
});

test('every owner reads the pointer type while a press is decided, then the holder alone through its lift', () => {
	const target = document.createElement('div');
	const seen: Array<[string, string | undefined, string | undefined]> = [];
	const note = (moment: string): void => {
		seen.push([moment, arbiter.pointerType(holder), arbiter.pointerType(other)]);
	};
	const other: PressOwner<string> = {
		grab: () => {
			note('grab');

			return;
		},
	};
	const holder: PressOwner<string> = {
		grab: () => 'press',
		lift: () => {
			note('lift');
		},
		release: () => {
			note('release');
		},
		start: () => {
			note('start');
		},
	};
	const arbiter = bindPresses(
		target,
		{
			admit: () => {
				note('admit');

				return true;
			},
			owners: [other, holder],
		},
		new AbortController().signal,
	);

	note('before');
	pointerAt(target, 'pointerdown', { pointerType: 'pen' });
	pointerAt(target, 'pointerup', { pointerType: 'pen' });
	note('after');

	expect(seen).toEqual([
		['before', undefined, undefined],
		['admit', 'pen', 'pen'],
		['grab', 'pen', 'pen'],
		['start', 'pen', undefined],
		['release', 'pen', undefined],
		['lift', 'pen', undefined],
		['after', undefined, undefined],
	]);
});

test('an element takes one live arbiter, and another once the first is gone', () => {
	const { connection, target } = bindOwners();
	const rebind = (): PressArbiter =>
		bindPresses(target, { owners: [] }, new AbortController().signal);

	expect(rebind).toThrow('already has a press arbiter');

	connection.abort();
	expect(rebind).not.toThrow();
});

const steps = fc.array(
	fc.record({
		isOnPart: fc.boolean(),
		pointerId: fc.integer({ max: 3, min: 1 }),
		type: fc.constantFrom(
			'abandon',
			'end',
			'lostpointercapture',
			'pointercancel',
			'pointerdown',
			'pointermove',
			'pointerup',
		),
	}),
	{ maxLength: 40 },
);

test.prop({
	declines: fc.subarray(['first', 'part', 'second']),
	isAbandoning: fc.boolean(),
	steps,
})(
	'whatever the pointers do, one owner holds at a time and every press taken is released once',
	({ declines, isAbandoning, steps: played }) => {
		const { arbiter, child, connection, log, owners, target } = bindOwners({
			declines,
			...(isAbandoning ? { secondPress: 'abandon' } : {}),
		});
		const count = (moment: string): number =>
			log.filter((entry) => entry.endsWith(` ${moment}`)).length;

		for (const { isOnPart, pointerId, type } of played) {
			if (type === 'abandon' || type === 'end') arbiter[type]();
			else pointerAt(isOnPart ? child : target, type, { pointerId });

			const held = Object.values(owners).filter((owner) => arbiter.current(owner) !== undefined);

			expect(count('start') - count('release')).toBe(held.length);
			expect(held.length).toBeLessThanOrEqual(1);
		}

		connection.abort();
		expect(count('release')).toBe(count('start'));
	},
);
