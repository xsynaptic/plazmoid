import { fc, test } from '@fast-check/vitest';
import { afterEach, describe, expect, vi } from 'vitest';

import type { PlaybackOptions, PlaybackReport } from '#monitor-playback.ts';

import { monitorPlayback } from '#monitor-playback.ts';

interface MediaFields {
	currentTime: number;
	duration: number;
	paused: boolean;
	seeking: boolean;
}

let monitoring: AbortController | undefined;

afterEach(() => {
	monitoring?.abort();
	monitoring = undefined;
	vi.restoreAllMocks();
});

function createMedia(): EventTarget & MediaFields {
	return Object.assign(new EventTarget(), {
		currentTime: 0,
		duration: NaN,
		paused: true,
		seeking: false,
	});
}

function createPage(overrides: Partial<PlaybackOptions> = {}, media = createMedia()) {
	const reports: Array<PlaybackReport> = [];

	function emit(type: string, fields: Partial<MediaFields> = {}): void {
		Object.assign(media, fields);
		media.dispatchEvent(new Event(type));
	}

	// One second per step, well inside the cap on a single step
	function hear(seconds: number): void {
		for (let elapsed = 0; elapsed < seconds; elapsed += 1) {
			emit('timeupdate', { currentTime: media.currentTime + 1 });
		}
	}

	function bind(): void {
		monitoring = new AbortController();
		monitorPlayback(media, {
			identify: () => 'voyager',
			onReport: (report) => {
				reports.push(report);
			},
			signal: monitoring.signal,
			...overrides,
		});
	}

	return { bind, emit, hear, media, reports };
}

describe('monitorPlayback', () => {
	test('reports the running total once every five minutes of heard time', () => {
		const page = createPage();

		page.bind();
		page.emit('playing', { paused: false });

		for (let position = 0.25; position <= 310; position += 0.25) {
			page.emit('timeupdate', { currentTime: position });
		}

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([300]);
	});

	test('a flagged seek adds nothing', () => {
		const page = createPage();

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		page.emit('seeking', { seeking: true });
		page.emit('timeupdate', { currentTime: 41.5 });
		page.emit('seeked', { currentTime: 41.5, seeking: false });
		page.emit('pause', { paused: true });

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40]);
	});

	test('a seek shorter than the step cap adds nothing when no timeupdate resyncs it', () => {
		const page = createPage();

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		page.emit('seeking', { currentTime: 41.5, seeking: true });
		page.emit('timeupdate', { seeking: false });
		page.emit('seeked');
		page.emit('timeupdate', { currentTime: 41.7 });
		page.emit('pause', { paused: true });

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40]);
	});

	test('an unflagged jump adds nothing, forward or back', () => {
		const page = createPage();

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		page.emit('timeupdate', { currentTime: 640 });
		page.emit('timeupdate', { currentTime: 610 });
		page.emit('pause', { paused: true });

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40]);
	});

	test('a pause reports the running total, and a second pause adds nothing', () => {
		const page = createPage();

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(45);
		page.emit('pause', { paused: true });
		page.emit('pause');

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([45]);
	});

	test('nothing is reported below the minimum', () => {
		const page = createPage({ minimumSeconds: 30 });

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(20);
		page.emit('pause', { paused: true });

		expect(page.reports).toHaveLength(0);

		page.emit('playing', { paused: false });
		page.hear(15);
		page.emit('pause', { paused: true });

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([35]);
	});

	test('a track shorter than the minimum reports once heard to its last second, with its duration', () => {
		const page = createPage({ minimumSeconds: 30 });

		page.bind();
		page.emit('playing', { duration: 20.6, paused: false });
		page.hear(18);
		page.emit('pause', { paused: true });

		expect(page.reports).toHaveLength(0);

		page.emit('playing', { paused: false });
		page.hear(1);
		page.emit('emptied', { duration: NaN, paused: true });

		expect(page.reports).toHaveLength(1);
		expect(page.reports[0]).toMatchObject({ durationSeconds: 20, heardSeconds: 19 });
	});

	test('a playback the identify hook declines is never reported', () => {
		let trackId: string | undefined = 'voyager';
		const page = createPage({ identify: () => trackId });

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		page.emit('pause', { paused: true });
		page.emit('emptied');

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40]);

		trackId = undefined;
		page.emit('playing', { paused: false });
		page.hear(60);
		page.emit('pause', { paused: true });

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40]);
	});

	test('emptied closes the listen, and the next play opens another', () => {
		let trackId = 'voyager';
		const page = createPage({ identify: () => trackId });

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		page.emit('pause', { paused: true });
		page.emit('emptied');

		trackId = 'uroboros';
		page.emit('playing', { paused: false });
		page.hear(50);
		page.emit('pause', { paused: true });

		const [first, second] = page.reports;

		expect(first?.trackId).toBe('voyager');
		expect(second?.trackId).toBe('uroboros');
		expect(second?.heardSeconds).toBe(50);
		expect(second?.listenId).not.toBe(first?.listenId);
	});

	test('ended closes the listen too', () => {
		const page = createPage();

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		page.emit('ended', { paused: true });
		page.emit('playing', { paused: false });
		page.hear(40);
		page.emit('pause', { paused: true });

		const [first, second] = page.reports;

		expect(page.reports).toHaveLength(2);
		expect(second?.listenId).not.toBe(first?.listenId);
	});

	test('binding to media already playing accrues without a playing event', () => {
		const page = createPage();

		page.media.paused = false;
		page.bind();
		page.hear(40);
		page.emit('pause', { paused: true });

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40]);
	});

	test('a hidden page reports, and aborting reports once and then stops', () => {
		const page = createPage();

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40]);

		page.hear(20);
		monitoring?.abort();
		monitoring = undefined;

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([40, 60]);

		page.hear(30);
		page.emit('pause', { paused: true });

		expect(page.reports).toHaveLength(2);
	});
});

describe('monitorPlayback across a handover between elements', () => {
	test('each element counts only its own track, and the old one stops counting', () => {
		const reports: Array<PlaybackReport> = [];
		let trackId = 'voyager';
		const outgoing = createMedia();
		const incoming = createMedia();
		const outgoingMonitor = new AbortController();
		const incomingMonitor = new AbortController();
		const options = {
			identify: () => trackId,
			onReport: (report: PlaybackReport) => {
				reports.push(report);
			},
		};

		monitorPlayback(outgoing, { ...options, signal: outgoingMonitor.signal });
		Object.assign(outgoing, { paused: false });
		outgoing.dispatchEvent(new Event('playing'));

		for (let second = 1; second <= 30; second++) {
			Object.assign(outgoing, { currentTime: second });
			outgoing.dispatchEvent(new Event('timeupdate'));
		}

		trackId = 'uroboros';
		outgoingMonitor.abort();
		monitorPlayback(incoming, { ...options, signal: incomingMonitor.signal });
		Object.assign(incoming, { paused: false });
		incoming.dispatchEvent(new Event('playing'));

		for (let second = 1; second <= 10; second++) {
			Object.assign(incoming, { currentTime: second });
			incoming.dispatchEvent(new Event('timeupdate'));
			Object.assign(outgoing, { currentTime: 30 + second });
			outgoing.dispatchEvent(new Event('timeupdate'));
		}

		incomingMonitor.abort();

		expect(reports.map(({ heardSeconds, trackId: id }) => [id, heardSeconds])).toEqual([
			['voyager', 30],
			['uroboros', 10],
		]);
	});

	test('a signal already aborted listens to nothing', () => {
		const media = createMedia();
		const onReport = vi.fn();

		monitorPlayback(media, { identify: () => 'voyager', onReport, signal: AbortSignal.abort() });
		Object.assign(media, { currentTime: 5, paused: false });
		media.dispatchEvent(new Event('playing'));
		media.dispatchEvent(new Event('pause'));

		expect(onReport).not.toHaveBeenCalled();
	});
});

interface MixCue {
	startSeconds: number;
	trackId: string;
}

const mixCues: Array<MixCue> = [
	{ startSeconds: 0, trackId: 'voyager' },
	{ startSeconds: 60, trackId: 'uroboros' },
	{ startSeconds: 100, trackId: 'nebula' },
	{ startSeconds: 140, trackId: 'quasar' },
];

const mixDurationSeconds = 200;

function identifyCue(media: MediaFields) {
	return () => {
		const index = mixCues.findLastIndex((cue) => cue.startSeconds <= media.currentTime);
		const cue = mixCues[index];
		if (!cue) return;

		const endSeconds = mixCues[index + 1]?.startSeconds ?? mixDurationSeconds;

		return { durationSeconds: endSeconds - cue.startSeconds, trackId: cue.trackId };
	};
}

function createMix(overrides: Partial<PlaybackOptions> = {}) {
	const media = createMedia();

	return createPage({ identify: identifyCue(media), ...overrides }, media);
}

function seek(page: ReturnType<typeof createPage>, seconds: number): void {
	page.emit('seeking', { currentTime: seconds, seeking: true });
	page.emit('timeupdate', { seeking: false });
	page.emit('seeked');
}

describe('monitorPlayback identifying each section of a mix', () => {
	test('crossing a cue mid-play closes one listen and opens the next from zero', () => {
		const page = createMix();

		page.bind();
		page.emit('playing', { duration: mixDurationSeconds, paused: false });
		page.hear(75);

		expect(page.reports).toHaveLength(1);
		expect(page.reports[0]).toMatchObject({
			durationSeconds: 60,
			heardSeconds: 60,
			trackId: 'voyager',
		});

		page.emit('pause', { paused: true });

		const [first, second] = page.reports;

		expect(page.reports).toHaveLength(2);
		expect(second).toMatchObject({ durationSeconds: 40, heardSeconds: 15, trackId: 'uroboros' });
		expect(second?.listenId).not.toBe(first?.listenId);
	});

	// The second seek settles with no `timeupdate`, as some engines do
	test('a seek across several cues opens a listen only where it lands', () => {
		const page = createMix();

		page.bind();
		page.emit('playing', { duration: mixDurationSeconds, paused: false });
		page.hear(30);
		seek(page, 150);
		page.hear(20);
		page.emit('seeking', { currentTime: 10, seeking: true });
		page.emit('seeked', { seeking: false });
		page.hear(5);
		page.emit('pause', { paused: true });

		expect(page.reports.map(({ heardSeconds, trackId }) => ({ heardSeconds, trackId }))).toEqual([
			{ heardSeconds: 30, trackId: 'voyager' },
			{ heardSeconds: 20, trackId: 'quasar' },
			{ heardSeconds: 5, trackId: 'voyager' },
		]);
		expect(new Set(page.reports.map((report) => report.listenId)).size).toBe(3);
	});

	test('a pause on a boundary leaves the next section to open when playback resumes', () => {
		const page = createMix();

		page.bind();
		page.emit('playing', { duration: mixDurationSeconds, paused: false });
		page.hear(59);
		page.emit('pause', { paused: true });
		page.emit('timeupdate', { currentTime: 60 });

		expect(page.reports.map((report) => report.trackId)).toEqual(['voyager']);

		page.emit('playing', { paused: false });
		page.hear(10);
		page.emit('pause', { paused: true });

		const [first, second] = page.reports;

		expect(page.reports).toHaveLength(2);
		expect(first?.heardSeconds).toBe(59);
		expect(second).toMatchObject({ heardSeconds: 10, trackId: 'uroboros' });
		expect(second?.listenId).not.toBe(first?.listenId);
	});

	test('a seek made while paused takes effect when playback resumes', () => {
		const page = createMix();

		page.bind();
		page.emit('playing', { duration: mixDurationSeconds, paused: false });
		page.hear(40);
		page.emit('pause', { paused: true });
		seek(page, 110);

		expect(page.reports.map((report) => report.trackId)).toEqual(['voyager']);

		page.emit('playing', { paused: false });
		page.hear(10);
		page.emit('pause', { paused: true });

		expect(page.reports.map((report) => report.trackId)).toEqual(['voyager', 'nebula']);
	});

	test('a section shorter than the minimum reports once heard to its last second, with its own length', () => {
		const page = createMix({ minimumSeconds: 50 });

		page.bind();
		page.emit('playing', { duration: mixDurationSeconds, paused: false });
		seek(page, 100);
		page.hear(38);
		page.emit('pause', { paused: true });

		expect(page.reports).toHaveLength(0);

		page.emit('playing', { paused: false });
		page.hear(1);
		page.emit('pause', { paused: true });

		expect(page.reports).toHaveLength(1);
		expect(page.reports[0]).toMatchObject({
			durationSeconds: 40,
			heardSeconds: 39,
			trackId: 'nebula',
		});
	});

	// The tick that first sees a new answer counts toward the listen it closes
	test('an undefined answer closes the listen and opens none until another answer comes', () => {
		let trackId: string | undefined = 'voyager';
		const page = createPage({ identify: () => trackId });

		page.bind();
		page.emit('playing', { paused: false });
		page.hear(40);
		trackId = undefined;
		page.hear(30);

		expect(page.reports.map((report) => report.heardSeconds)).toEqual([41]);

		trackId = 'uroboros';
		page.hear(20);
		page.emit('pause', { paused: true });

		const [first, second] = page.reports;

		expect(second).toMatchObject({ heardSeconds: 19, trackId: 'uroboros' });
		expect(second?.listenId).not.toBe(first?.listenId);
	});

	test('a stable answer keeps one listen through seeks, pauses and periodic reports', () => {
		const identify = vi.fn(() => ({ durationSeconds: 600, trackId: 'voyager' }));
		const page = createPage({ identify });

		page.bind();
		page.emit('playing', { duration: 7200, paused: false });
		page.hear(200);
		seek(page, 3000);
		page.hear(150);
		page.emit('pause', { paused: true });
		page.emit('playing', { paused: false });
		page.hear(10);
		page.emit('pause', { paused: true });

		expect(identify.mock.calls.length).toBeGreaterThan(300);
		expect(page.reports.map((report) => report.heardSeconds)).toEqual([300, 350, 360]);
		expect(new Set(page.reports.map((report) => report.listenId)).size).toBe(1);
		expect(page.reports.every((report) => report.durationSeconds === 600)).toBe(true);
	});
});

interface EngineStep {
	isPositionLate: boolean;
	isTabHidden: boolean;
	kind: 'end' | 'hide' | 'jump' | 'pause' | 'play' | 'seek' | 'switch' | 'tick';
	quarters: number;
}

interface HeardReport extends PlaybackReport {
	heardBySimulator: number | undefined;
	session: number | undefined;
}

interface Checkpoint {
	heard: number;
	reportsSent: number;
	session: number;
}

interface SimulatedPlayback extends Pick<PlaybackOptions, 'minimumSeconds' | 'reportEverySeconds'> {
	duration: number;
	isPlayingAtBind: boolean;
	steps: Array<EngineStep>;
}

function engineStep(kind: EngineStep['kind'], quarters: fc.Arbitrary<number>, weight: number) {
	return {
		arbitrary: fc.record({
			isPositionLate: fc.boolean(),
			isTabHidden: fc.boolean(),
			kind: fc.constant(kind),
			quarters,
		}),
		weight,
	};
}

const noQuarters = fc.constant(0);

const tickQuarters = fc.integer({ max: 8, min: 1 });
const seekQuarters = fc.integer({ max: 12, min: -12 });
const jumpQuarters = fc.oneof(fc.integer({ max: -1, min: -12 }), fc.integer({ max: 16, min: 9 }));

// Steps are whole quarter seconds because those add up exactly in floating point, so totals can be compared with `toBe`
// Seeks and jumps stay within a few seconds of the playhead, the range where one could pass for playback
// A jump moves the clock back, or forward past the two-second cap, without a seek; nobody heard it, so the simulator doesn't count it
const engineSteps = fc.array(
	fc.oneof(
		engineStep('tick', tickQuarters, 8),
		engineStep('end', noQuarters, 1),
		engineStep('hide', noQuarters, 1),
		engineStep('pause', noQuarters, 1),
		engineStep('play', noQuarters, 1),
		engineStep('switch', noQuarters, 1),
		engineStep('seek', seekQuarters, 3),
		engineStep('jump', jumpQuarters, 2),
	),
	{ maxLength: 60, size: 'max' },
);

const engineOrderedPlayback = fc.record({
	duration: fc.constantFrom(NaN, 2.5, 600.5),
	isPlayingAtBind: fc.boolean(),
	minimumSeconds: fc.constantFrom(0, 3),
	reportEverySeconds: fc.constantFrom(2, 300),
	steps: engineSteps,
});

// Events fire in the order browsers use: a seek clears `seeking` before its `timeupdate` and `seeked`
// `isPositionLate` covers engines where the new position only shows up in a `timeupdate` fired mid-seek
// Playback ends with a pause; a track switch fires `emptied` and no pause, because `load()` discards the one `reset()` queued
// `load()` also fires a `timeupdate` when it resets a nonzero position to 0
function simulateEngine({ duration, isPlayingAtBind, steps, ...options }: SimulatedPlayback) {
	const media = Object.assign(new EventTarget(), {
		currentTime: 0,
		duration,
		paused: !isPlayingAtBind,
		seeking: false,
	});
	const heardBySession: Array<number> = isPlayingAtBind ? [0] : [];
	const checkpoints: Array<Checkpoint> = [];
	const reports: Array<HeardReport> = [];
	let session: number | undefined = isPlayingAtBind ? 0 : undefined;
	let hasEnded = false;

	function emit(type: string, fields: Partial<MediaFields> = {}): void {
		Object.assign(media, fields);
		media.dispatchEvent(new Event(type));
	}

	function checkpoint(): void {
		if (session === undefined) return;

		checkpoints.push({ heard: heardBySession[session] ?? 0, reportsSent: reports.length, session });
	}

	function seek(seconds: number, isPositionLate: boolean): void {
		if (isPositionLate) {
			emit('seeking', { seeking: true });
			emit('timeupdate', { currentTime: seconds });
		} else {
			emit('seeking', { currentTime: seconds, seeking: true });
		}

		emit('timeupdate', { seeking: false });
		emit('seeked');
		hasEnded = false;
	}

	function hide(isTabHidden: boolean): void {
		if (isTabHidden) {
			const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

			document.dispatchEvent(new Event('visibilitychange'));
			visibility.mockRestore();
		} else {
			window.dispatchEvent(new Event('pagehide'));
		}

		checkpoint();
	}

	function play(): void {
		if (!media.paused) return;
		if (hasEnded) seek(0, false);

		if (session === undefined) {
			session = heardBySession.length;
			heardBySession.push(0);
		}

		emit('playing', { duration, paused: false });
	}

	const engine: Record<EngineStep['kind'], (step: EngineStep) => void> = {
		end: () => {
			if (media.paused) return;

			emit('pause', { paused: true });
			emit('ended');
			checkpoint();
			hasEnded = true;
			session = undefined;
		},
		hide: (step) => {
			hide(step.isTabHidden);
		},
		jump: (step) => {
			if (media.paused) return;

			emit('timeupdate', { currentTime: Math.max(0, media.currentTime + step.quarters / 4) });
		},
		pause: () => {
			if (media.paused) return;

			emit('pause', { paused: true });
			checkpoint();
		},
		play,
		seek: (step) => {
			seek(Math.max(0, media.currentTime + step.quarters / 4), step.isPositionLate);
		},
		switch: () => {
			emit('emptied', { duration: NaN, paused: true });
			if (media.currentTime !== 0) emit('timeupdate', { currentTime: 0 });
			checkpoint();
			hasEnded = false;
			session = undefined;
		},
		tick: (step) => {
			if (session === undefined || media.paused) return;

			heardBySession[session] = (heardBySession[session] ?? 0) + step.quarters / 4;
			emit('timeupdate', { currentTime: media.currentTime + step.quarters / 4 });
		},
	};

	const monitoring = new AbortController();

	monitorPlayback(media, {
		...options,
		identify: () => 'voyager',
		onReport: (report) => {
			reports.push({
				...report,
				heardBySimulator: session === undefined ? undefined : heardBySession[session],
				session,
			});
		},
		signal: monitoring.signal,
	});

	for (const step of steps) engine[step.kind](step);

	monitoring.abort();
	checkpoint();

	return { checkpoints, reports };
}

function reportFromSeconds(minimumSeconds: number, durationSeconds: number | undefined): number {
	if (durationSeconds === undefined) return minimumSeconds;

	return Math.min(minimumSeconds, durationSeconds - 1);
}

describe('monitorPlayback over any engine-ordered playback', () => {
	test.prop([engineOrderedPlayback])(
		'a listen reports only whole seconds heard, and has sent them all by every pause, hide, end or switch',
		(playback) => {
			const { checkpoints, reports } = simulateEngine(playback);
			const durationSeconds = Number.isFinite(playback.duration)
				? Math.floor(playback.duration)
				: undefined;
			const reportFrom = reportFromSeconds(playback.minimumSeconds, durationSeconds);
			const sessionByListen = new Map<string, number | undefined>();

			for (const report of reports) {
				expect(report.heardSeconds).toBe(Math.floor(report.heardBySimulator ?? NaN));
				expect(report.heardSeconds).toBeGreaterThanOrEqual(reportFrom);
				expect(report.durationSeconds).toBe(durationSeconds);
				expect(sessionByListen.get(report.listenId) ?? report.session).toBe(report.session);

				sessionByListen.set(report.listenId, report.session);
			}

			expect(new Set(sessionByListen.values()).size).toBe(sessionByListen.size);

			for (const { heard, reportsSent, session } of checkpoints) {
				const sent = reports.slice(0, reportsSent).findLast((report) => report.session === session);
				const isReportable = Math.floor(heard) >= Math.max(1, reportFrom);

				expect(sent?.heardSeconds).toBe(isReportable ? Math.floor(heard) : undefined);
			}
		},
	);
});
