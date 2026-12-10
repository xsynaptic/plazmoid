import { spokenDuration } from '@xsynaptic/plazmoid-ui';

import { formatTemplate } from '#lib/format.ts';

interface SpokenPosition {
	currentSeconds: number;
	durationSeconds: number | undefined;
}

export function formatSpokenPosition(
	template: string,
	control: HTMLElement,
	{ currentSeconds, durationSeconds }: SpokenPosition,
): string {
	const language = control.closest<HTMLElement>('[lang]')?.lang;
	const current = spokenDuration(currentSeconds, language);
	if (durationSeconds === undefined) return current;

	return formatTemplate(template, {
		current,
		duration: spokenDuration(durationSeconds, language),
	});
}
