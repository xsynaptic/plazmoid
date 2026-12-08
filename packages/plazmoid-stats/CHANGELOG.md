# @xsynaptic/plazmoid-stats

## 0.4.0

### Minor Changes

- `monitorPlayback` takes a `signal` in place of returning a stop function.

## 0.3.0

### Minor Changes

- `identify` is read as playback advances, and a new answer closes the listen and opens another. It may answer `{ trackId, durationSeconds }` to judge a section of a mix by its own length.

## 0.2.0

### Minor Changes

- A track shorter than `minimumSeconds` reports once all but its last second is heard, and reports carry `durationSeconds`.

## 0.1.0

### Minor Changes

- First release
