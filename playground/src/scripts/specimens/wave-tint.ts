type WaveControl = 'waveform' | 'wavestrip';

interface Tinted {
	dynamics?: 'energy' | 'onsets';
	hue?: 'spectral';
	style?: string;
}

export function tintedStyle(
	control: WaveControl,
	{ dynamics, hue, style }: Tinted,
): string | undefined {
	const declarations = [
		style,
		hue && `--pzm-${control}-tint-hue: ${hue}`,
		dynamics && `--pzm-${control}-tint-dynamics: ${dynamics}`,
	].filter(Boolean);

	return declarations.length > 0 ? declarations.join('; ') : undefined;
}

const paletteStops = {
	amber: ['oklch(0.46 0.14 48)', 'oklch(0.72 0.17 58)', 'oklch(0.93 0.06 70)'],
	heat: ['oklch(0.5 0.17 30)', 'oklch(0.72 0.18 55)', 'oklch(0.92 0.08 92)'],
	ice: ['oklch(0.42 0.14 262)', 'oklch(0.68 0.15 240)', 'oklch(0.94 0.05 210)'],
	spectrum: ['oklch(0.66 0.2 28)', 'oklch(0.8 0.17 85)', 'oklch(0.74 0.13 210)'],
} as const;

export function tintPalette(control: WaveControl, name: keyof typeof paletteStops): string {
	return `--pzm-${control}-tint-palette: ${paletteStops[name].join(', ')}`;
}
