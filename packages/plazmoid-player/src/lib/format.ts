import type { PlayerTimeMode } from '#types.ts';

export function formatModeClock(
	seconds: number,
	{
		durationSeconds,
		format,
		timeMode,
	}: {
		durationSeconds: number | undefined;
		format: (seconds: number) => string;
		timeMode: PlayerTimeMode;
	},
): string {
	if (timeMode === 'remaining' && durationSeconds !== undefined) {
		return format(Math.min(0, Math.floor(seconds) - Math.floor(durationSeconds)));
	}

	return format(seconds);
}

export function formatTemplate(template: string, values: Record<string, number | string>): string {
	return template.replaceAll(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
}
