# @xsynaptic/plazmoid-player

## 0.28.0

### Minor Changes

- New `--pzm-screen-edge` colours every screen's edge from the root; unset, each surface still derives its own.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.49.1

## 0.27.0

### Minor Changes

- The panel's zoom keys step the same levels as its buttons, and the progress strip's hover label is now its readout. `zoomPanel` is removed from the view store.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.49.0

## 0.26.1

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.48.0

## 0.26.0

### Minor Changes

- New `isProgressStripScreen` and `isOverlayPanelScreen` options set the strip and the overlay's panel in a screen. The bar's strip now fills its row; removed `--pzm-progress-strip-height-bar`.

## 0.25.0

### Minor Changes

- The bar's track box is a screen glazed by `--pzm-screen-glass`, surface colours derive from the surface they sit on, and the `is*Enabled` options apply live. New `formatClock` option and track metadata cell. Removed: the seek count with `--pzm-seek-count-*`.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.47.0

## 0.24.4

### Patch Changes

- The bar's panel features `pzm-bar-panel` to distinguish it from the overlay; the close element in the overlay head features `pzm-overlay-head-close` to distinguish it from the sheet.
- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.46.0

## 0.24.3

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @xsynaptic/plazmoid-core@0.13.0
  - @xsynaptic/plazmoid-ui@0.45.1

## 0.24.2

### Patch Changes

- The bar's `--pzm-texture` layer now shows above its background.

## 0.24.1

### Patch Changes

- The seek count is marked `data-pzm-stacked`, following plazmoid-ui.
- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.45.0

## 0.24.0

### Minor Changes

- The play button's loading spinner is plazmoid-ui's new running light; `--pzm-loader-track` is removed.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.44.0

## 0.23.0

### Minor Changes

- The round buttons stop setting `--pzm-button-face-radius-ratio`, which plazmoid-ui removed.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.43.0

## 0.22.0

### Minor Changes

- `startAstroPlayer` takes a storage namespace first; `theme.css` drops plazmoid-ui's defaults and `--pzm-font-family`.

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.42.0
  - @xsynaptic/plazmoid-core@0.12.0

## 0.21.0

### Minor Changes

- Peers on `@xsynaptic/plazmoid-ui`. The panel's waveform takes the library's `--pzm-waveform-*` tokens, the stock tokens sit on `pzm-root`, the volume dial's are `--pzm-volume-*`, and the play button's loading ring is the library's busy spinner. Its sheets ship with nesting flattened and masks prefixed, so the overlay's layouts hold on Chrome 111 and Safari 16.4. Focus, progress, radius and fade tokens are renamed to sit beside the library's.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-ui@0.41.0

## 0.20.1

### Patch Changes

- Buttons take the controls' default press scale.

## 0.20.0

### Minor Changes

- The panel tints neighbouring tracks, styled by `--pzm-adjacent-*`.

## 0.19.0

### Minor Changes

- The panel draws a chunk of the previous track that lands after the crossing.

## 0.18.1

### Patch Changes

- The panel names a track's first cue instead of the track when the cue starts within 50 ms of the start.

## 0.18.0

### Minor Changes

- The panel draws the previous and next tracks either side of the current one, and marks where each track starts.
- The waveform draws the next track at the track change.

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @xsynaptic/plazmoid-core@0.11.0

## 0.17.0

### Minor Changes

- `PlayerIcons` requires a `playing` icon, which replaces the animated bars.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-core@0.10.1

## 0.16.0

### Minor Changes

- The stock Shuffle button reports a `shuffle` press carrying `isShuffling`.

### Patch Changes

- The scrub readout no longer names the previous cue point when the next one starts partway through a second.
- Updated dependencies
  - @xsynaptic/plazmoid-core@0.10.0

## 0.15.3

### Patch Changes

- Explicit state for waveform chunk loading and the overlay's dialogs

## 0.15.2

### Patch Changes

- Split and save preferences from one key list per store, and build the overlay artwork breakpoint from the layout's constants

## 0.15.1

### Patch Changes

- An unset `pzm-root` option reads `undefined`.
- Updated dependencies
- Updated dependencies
  - @xsynaptic/plazmoid-core@0.9.1
  - @xsynaptic/plazmoid-wavedata@0.4.0

## 0.15.0

### Minor Changes

- Adds a `preferences` adapter and a waveform theme switcher. Breaking: outside Astro, call `bindPreferences`; themes go on `[data-waveform-theme]`; `PlayerIcons` and `PlayerLabels` require `waveformTheme`

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-core@0.9.0

## 0.14.0

### Minor Changes

- Breaking: `PlayerLabels` requires `trackMenuEmpty`, the menu button's name while no track is displayed

### Patch Changes

- Reorder overlay head tabs

## 0.13.0

### Minor Changes

- Adds waveform themes the listener can switch between, and a `panelControls` option for your own controls beside the panel's zoom buttons. **Breaking:** `--pzm-tint-1` to `-5` become one `--pzm-tint-palette` list, and `pzm-panel-zoom` and its define entry become `pzm-panel-controls`, with size tokens ending in `-panel`.

## 0.12.0

### Minor Changes

- Adds metadata cells to queue and tracklist rows, and `queueHeader` for the queue's header.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-core@0.8.0

## 0.11.1

### Patch Changes

- The waveform panel opens on a queued track before playback, showing the track the strip shows; it seeks once the track loads. A long title no longer widens the phone overlay's deck past the cover.
- The queue now opens scrolled to the current track instead of the top.

## 0.11.0

### Minor Changes

- Adds `onTrackMenu`, which draws a "more" button for a track in the bar, the overlay and each queue row and hands the host what it needs to draw its own menu. `PlayerIcons` requires `more` and `PlayerLabels` requires `trackMenu`.

## 0.10.0

### Minor Changes

- The player now draws its own playing bars, so `playing` is no longer in `PlayerIcons`. A new `--pzm-icon-shift` token moves an off-center glyph along with its count.

## 0.9.0

### Minor Changes

- Alias tokens like `--pzm-current-icon` are optional; adds `--pzm-duration`; `--pzm-row-inset` is internal.

## 0.8.0

### Minor Changes

- Adds `--pzm-line-height*`, `--pzm-texture-reach-bar` and `--pzm-button-px-zoom`; `theme.css` sets `color-scheme: dark`; the scope toggle's focus ring shows.

## 0.7.0

### Minor Changes

- `icons` is required, with the stock set in `./icons` and its spacing in `./icons.css`; the stock look moves to an opt-in `./theme.css`, and icon sizes and spacing are tokens (`--pzm-icon-px-*`, `--pzm-icon-inset`). The player's internal custom properties move to `--_pzm-*`.

## 0.6.0

### Minor Changes

- New tokens for the panel's waveform, all off by default: `--pzm-tint-onset-edge`, `--pzm-tint-hardness`, `--pzm-tint-outline-curve` and `--pzm-tint-peaks-spread`.
- `--pzm-tint-smoothing` can take two times, one for zoomed out and one for zoomed in.
- Right-click a waveform with a mouse to play or pause. The press reports the `waveform` origin. Set `isWaveformTransportEnabled: false` to turn it off.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-core@0.7.0

## 0.5.0

### Minor Changes

- `onPress` hears the player, the page and the lock screen; `onEvent` drops `opened`.

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-core@0.6.0

## 0.4.1

### Patch Changes

- Document `urls.tracks` and pages that ship controls with no payload.
- Updated dependencies
  - @xsynaptic/plazmoid-core@0.5.0

## 0.4.0

### Minor Changes

- `createPlayer` no longer takes `urls` or `seekSeconds`; configure the store instead. `startAstroPlayer`'s function receives the host's JSON script and can return `seekSeconds`, and its hooks gain `onEvent`.

### Patch Changes

- If the scope fails to load, it now switches off and reports the error once instead of retrying on every resize; pressing it tries again. Turning the scope off also stops it straight away when the skin has no fade-out transition.
- Updated dependencies
  - @xsynaptic/plazmoid-core@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-wavedata@0.3.0

## 0.3.0

### Minor Changes

- Reads wavedata version 2 in one range per chunk and draws the overview from its absolute levels; version 1 is no longer read.

## 0.2.0

### Minor Changes

- Add `startAstroPlayer` to `./astro`, which mounts the player into `[data-pzm-host]`; `bindAstroRouter` and `loadPersistedStylesheet` are no longer exported.
- The panel's waveform zooms with a plain mouse wheel, not only a ctrl or cmd wheel.

## 0.1.1

### Patch Changes

- The skin resets its own buttons, paragraphs and lists, so it no longer needs a host reset.

## 0.1.0

### Minor Changes

- First release
