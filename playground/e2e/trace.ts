import type { CDPSession } from '@playwright/test';

export interface TraceEvent {
	args?: {
		data?: {
			compositeFailed?: number;
			displayName?: string;
			unsupportedProperties?: Array<string>;
		};
		elementCount?: number;
	};
	id2?: { local?: string };
	name: string;
	ph: string;
	ts: number;
}

export async function readTrace(
	session: CDPSession,
	body: () => Promise<void>,
): Promise<Array<TraceEvent>> {
	const events: Array<TraceEvent> = [];
	const collect = ({ value }: { value: Array<object> }): void => {
		events.push(...(value as Array<TraceEvent>));
	};

	session.on('Tracing.dataCollected', collect);
	await session.send('Tracing.start', {
		categories: 'devtools.timeline,blink.user_timing',
		transferMode: 'ReportEvents',
	});
	await body();

	const done = new Promise((resolve) => session.once('Tracing.tracingComplete', resolve));

	await session.send('Tracing.end');
	await done;
	session.off('Tracing.dataCollected', collect);

	return events;
}
