import { createWavedataWriter } from '@xsynaptic/plazmoid-wavedata';

const sampleRate = 44_100;
// Left and right, then each band's left and right, low first, as the overall graph lays them out
const channelCount = 8;

// A whole number of 16-bit steps, which the writer requires of its stereo channels
function amplitudeAt(second: number): number {
	return Math.round(12_000 + 10_000 * Math.abs(Math.sin(second / 5))) / 32_768;
}

function bandLevelsAt(second: number): [number, number, number] {
	return [
		0.05 + 0.6 * Math.abs(Math.sin(second / 3)),
		0.05 + 0.4 * Math.abs(Math.sin(second / 7 + 1)),
		0.02 + 0.3 * Math.abs(Math.sin(second / 2 + 2)),
	];
}

function secondOf(second: number): Uint8Array {
	const amplitude = amplitudeAt(second);
	const [low, mid, high] = bandLevelsAt(second);
	const samples = new Float32Array(sampleRate * channelCount);

	for (let frame = 0; frame < sampleRate; frame += 1) {
		const sign = frame % 2 === 0 ? 1 : -1;

		samples.set(
			[sign * amplitude, -sign * amplitude, low, low, mid, mid, high, high],
			frame * channelCount,
		);
	}

	return new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
}

export function writeFixtureWavedata(seconds: number) {
	const writer = createWavedataWriter({ hasBands: true, mode: 'overall', sampleRate });

	for (let second = 0; second < seconds; second += 1) writer.push(secondOf(second));

	return writer.finish();
}
