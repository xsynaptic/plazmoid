import type { PzmWaveform, PzmWavestrip, StripReadout } from '@xsynaptic/plazmoid-ui';

import { writeText } from '@xsynaptic/plazmoid-ui/element';

type Marker = PzmWavestrip['markers'][number];

function readText(text: string | undefined) {
	if (text === undefined) return {};

	const runs = text.replaceAll('_', ' ').split('|');

	return { label: runs.join(', '), ...(runs.length > 1 ? { runs } : {}) };
}

function readMarker(token: string): Marker {
	const isDimmed = token.endsWith('~');
	const [placed = '', text] = token.replace(/~$/, '').split('=', 2);
	const [times = '', kind] = placed.split(':', 2);
	const [start = NaN, end] = times.split('..', 2).map(Number);

	return {
		start,
		...(end === undefined ? {} : { end }),
		...(kind === undefined ? {} : { kind }),
		...readText(text),
		...(isDimmed ? { dimmed: true } : {}),
	};
}

function drawRuns(marker: Marker, element: HTMLElement): void {
	const runs = Array.isArray(marker.runs) ? marker.runs.map(String) : [marker.label ?? ''];

	element.append(
		...runs.map((run, index) => {
			const part = document.createElement('span');

			part.textContent = run;
			if (index > 0) part.style.cssText = 'margin-inline-start: 0.4em; opacity: 0.65';

			return part;
		}),
	);
}

function drawHotCue(marker: Marker, element: HTMLElement): void {
	const badge = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

	badge.setAttribute('viewBox', '0 0 10 10');
	badge.style.display = 'block';
	badge.innerHTML =
		'<rect width="10" height="10" rx="2" fill="currentcolor" /><text x="5" y="7.7" fill="#18181b" font-family="ui-monospace, monospace" font-size="7.5" font-weight="700" text-anchor="middle"></text>';

	const letter = badge.querySelector('text');

	if (letter) letter.textContent = marker.label ?? '';
	element.replaceChildren(badge);
}

function drawCueReadout(
	wavestrip: PzmWavestrip,
	{ marker, seconds }: StripReadout,
	element: HTMLElement,
): void {
	if (!element.hasChildNodes()) {
		const name = document.createElement('span');

		name.style.cssText = 'margin-inline-start: 0.6em; opacity: 0.65';
		element.append(document.createElement('span'), name);
	}

	const [time, name] = element.children;

	if (time) writeText(time, wavestrip.formatClock(seconds));
	if (name) writeText(name, marker?.label ?? '');
}

for (const control of document.querySelectorAll<PzmWaveform | PzmWavestrip>(
	':is(pzm-waveform, pzm-wavestrip)[data-markers]',
)) {
	control.markers = (control.dataset.markers ?? '').split(/\s+/).filter(Boolean).map(readMarker);
}

for (const waveform of document.querySelectorAll<PzmWaveform>('pzm-waveform[data-markers*="|"]')) {
	waveform.renderLabel = drawRuns;
}

for (const wavestrip of document.querySelectorAll<PzmWavestrip>(
	'pzm-wavestrip[data-marker-shapes]',
)) {
	wavestrip.renderMarker = drawHotCue;
}

for (const wavestrip of document.querySelectorAll<PzmWavestrip>(
	'pzm-wavestrip[data-lane-readout]',
)) {
	wavestrip.renderReadout = (shown, element) => {
		drawCueReadout(wavestrip, shown, element);
	};
}
