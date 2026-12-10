import type { WaveformTintInputs } from '#elements/wave-tint-slot.ts';
import type { BandTable, WaveformBands } from '#lib/band-levels.ts';
import type { WaveformTint } from '#lib/waveform-tint.ts';

import { bandTable } from '#lib/band-levels.ts';
import { createReadyTint } from '#lib/ready-tint.ts';
import { createWaveformTinter, tintReadiness } from '#lib/waveform-tint.ts';

export function waveformTint(
	localName: string,
): (inputs: WaveformTintInputs) => undefined | WaveformTint {
	const readyTint = createReadyTint(localName);
	const tinter = createWaveformTinter();
	let kept: undefined | { table: BandTable | undefined; write: object };

	const tableFor = (bands: undefined | WaveformBands, write: object): BandTable | undefined => {
		if (kept?.write !== write) kept = { table: bandTable(bands), write };

		return kept.table;
	};

	return ({ bands, bandsWrite, computed, palette, peaks, range }) => {
		const tint = readyTint(
			[computed, palette],
			(cell) => tintReadiness(cell, { bands: tableFor(bands, bandsWrite), peaks }),
			{ 'bands.medians': bands, 'peaks.rmsRange': peaks },
		);
		if (!tint) return;

		const { numbers, times } = computed;

		return tinter.prepare(tint.ready, {
			canvas: tint.canvas,
			palette: tint.palette,
			peaksDepth: numbers.peaksDepth,
			range,
			tintOnsetEdge: numbers.tintOnsetEdge,
			tintSensitivity: numbers.tintSensitivity,
			tintSmoothing: times.tintSmoothing,
			tintSteps: numbers.tintSteps,
		});
	};
}
