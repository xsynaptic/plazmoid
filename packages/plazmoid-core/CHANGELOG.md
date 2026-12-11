# @xsynaptic/plazmoid-core

## 0.13.0

### Minor Changes

- Exports `retryDelayMs`; a `play-rejected` diagnostic always carries `isActivationLive`.

## 0.12.0

### Minor Changes

- `storage` is required, and `createLocalStorage(namespace)` keeps a site's keys apart; a restored track `urls.tracks` leaves out is dropped.

## 0.11.1

### Patch Changes

- Preparing the next track reads the `nextTrack` selector.

## 0.11.0

### Minor Changes

- Adds the `nextTrack` and `previousTrack` selectors.
- The next track preloads into a second element and starts without a pause; `observeMediaElement` replaces `whenMediaElement`.

## 0.10.1

### Patch Changes

- A state change re-marks only the rows it touches; call `refresh()` after adding rows to the page.

## 0.10.0

### Minor Changes

- The stock Shuffle button reports a `shuffle` press carrying `isShuffling`.

## 0.9.1

### Patch Changes

- Restore stored state as the store's initial state.
- Updated dependencies
  - @xsynaptic/plazmoid-wavedata@0.4.0

## 0.9.0

### Minor Changes

- Breaking: the store no longer persists volume and mute

## 0.8.0

### Minor Changes

- Adds `setQueueOrder`, and a `metadata` record on tracks and cue points, typed through `PlazmoidRegister`.

## 0.7.1

### Patch Changes

- Fix the player sometimes showing loading or playing while paused, after quick presses while a track was still loading. Track details from a resolver that has since been replaced no longer overwrite the new ones.

## 0.7.0

### Minor Changes

- `PressOrigin` gains `waveform`.

## 0.6.0

### Minor Changes

- `ControlPress` becomes `PlayerPress`, and `bindMediaSession` takes `onPress`.

## 0.5.0

### Minor Changes

- Add `PlayerUrls.tracks`, which resolves rows the page payload lacks. Detail is asked for only for the displayed and next tracks.

## 0.4.0

### Minor Changes

- Tracks carry their own `sources`, and `PlayerUrls.stream` is optional. `playTrack` takes one track and `queueTrack` is gone. Adds `bindPlaybackEvents`.

## 0.3.1

### Patch Changes

- Updated dependencies
  - @xsynaptic/plazmoid-wavedata@0.3.0

## 0.3.0

### Minor Changes

- `TrackDetail.waveform` carries the wavedata version 2 descriptor, overview included, replacing `peaks` and `waveformOverview`.

## 0.2.0

### Minor Changes

- Add `whenMediaElement`; the engine now exists by the time the loading state is published.

## 0.1.1

### Patch Changes

- Add `data-pzm-queue-tracks` and `data-pzm-play-from` page controls, with `queueTracks` and a start track on `playQueue`; `data-pzm-queue-track` on an empty queue now adds only its own track.

## 0.1.0

### Minor Changes

- First release
