import { installWaveTint } from '#elements/wave-tint-slot.ts';
import { waveformTint } from '#elements/waveform-tint-plugin.ts';
import { wavestripTint } from '#elements/wavestrip-tint-plugin.ts';

installWaveTint({ waveform: waveformTint, wavestrip: wavestripTint });
