# @xsynaptic/plazmoid-ui

## 0.49.1

### Patch Changes

- A region defined before its wavestrip is drawn when the strip connects. `--pzm-corner-shape` leaves a round button round.

## 0.49.0

### Minor Changes

- The waveform draws from one `source`, which replaces `peaks`, `bands`, `pending` and `requestPeaks`, and steps its zoom by `zoom-steps`. The wavestrip's readout takes `renderReadout` and `readout-placement`; `markerPart` is removed.

## 0.48.0

### Minor Changes

- The XY pad takes `x-key-step`, `y-key-step`, `x-spoken-step` and `y-spoken-step`, and a wavestrip region's keys follow the strip's `key-step`. A second pointer starts nothing while a switch's momentary position or a number box's arrow is held.

## 0.47.0

### Minor Changes

- Screens gain curve, scan, bloom and sheen tokens and keep their glass under their content. New `--pzm-corner-shape`, wavestrip marker paint tokens and a `formatClock` property on the wave controls.

## 0.46.1

### Patch Changes

- An overflowing ticker lifts its fade while focus is inside it, so a focused link never sits under the end fade.

## 0.46.0

### Minor Changes

- Every control writes `data-pzm-element` on its host as it connects, naming its control (`dial`, `meter`), and the sheets find a host by it whatever its tag. A slider's `--pzm-slider-groove-edge` draws a 1px line just above its groove, and a button's pressed and released legends now hide through `data-pzm-hidden`.

## 0.45.1

### Patch Changes

- Controls attach `ElementInternals` and open the readout popover without feature checks.

## 0.45.0

### Minor Changes

- A button's stacked legend is now `data-pzm-stacked`, and `ReadoutShown` is exported.

## 0.44.0

### Minor Changes

- A busy button's spinner is now a point of light with a trail that runs round the cap under its face, drawn in a `.pzm-button-spinner` part. `--pzm-button-spinner-unlit` is removed, and `data-pzm-essential-motion` moves from the cap to that part, so a reduced-motion reset exempts `[data-pzm-essential-motion]` alone.

## 0.43.0

### Minor Changes

- `--pzm-button-face-radius-ratio` is removed: a button's face now follows its cap, and `--pzm-button-radius-ratio` measures the cap, so a well no longer eats into its corner. Buttons, segmented strips and toggles share one softer well, with no floor under a button or strip and plain shade under a toggle's track. New: `--pzm-sheen-turn` turns the sheen of a keycap, slider cap or dial.

## 0.42.0

### Minor Changes

- A busy button's cap carries `data-pzm-essential-motion` for reduced-motion resets to exempt.

## 0.41.0

### Minor Changes

- First release under this name. `./element` exports the controls' base element and `splitCommaList`, themes are `./themes/<name>.css` with `.pzm-theme-<name>`, and a button's stacked legend is `data-pzm-button-stacked`. New: a busy button's spinner (`--pzm-button-spinner`; a reduced-motion reset exempts `[busy] .pzm-button-cap::after`), the wavestrip's `markerPart(index)`, a value control's `readoutShown` and `pzm-readout`, and `spokenDuration`. Focus is set by `--pzm-focus-width` and `--pzm-focus-offset`, and caps take lit and disabled colours.
