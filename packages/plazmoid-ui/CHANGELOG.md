# @xsynaptic/plazmoid-ui

## 0.42.0

### Minor Changes

- A busy button's cap carries `data-pzm-essential-motion` for reduced-motion resets to exempt.

## 0.41.0

### Minor Changes

- First release under this name. `./element` exports the controls' base element and `splitCommaList`, themes are `./themes/<name>.css` with `.pzm-theme-<name>`, and a button's stacked legend is `data-pzm-button-stacked`. New: a busy button's spinner (`--pzm-button-spinner`; a reduced-motion reset exempts `[busy] .pzm-button-cap::after`), the wavestrip's `markerPart(index)`, a value control's `readoutShown` and `pzm-readout`, and `spokenDuration`. Focus is set by `--pzm-focus-width` and `--pzm-focus-offset`, and caps take lit and disabled colours.
