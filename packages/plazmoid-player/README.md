# @xsynaptic/plazmoid-player

The interface for the Plazmoid audio player: a bar with a queue tray, a waveform panel, a scope and a full-screen view on phones, built from custom elements in [`@xsynaptic/plazmoid-ui`](../plazmoid-ui). Playback is [`@xsynaptic/plazmoid-core`](https://www.npmjs.com/package/@xsynaptic/plazmoid-core).

## Usage

Install with its peers, `@xsynaptic/plazmoid-core` and `@xsynaptic/plazmoid-ui`.

```ts
import { createLocalStorage, createPlayerStore } from '@xsynaptic/plazmoid-core';
import { createPlayer, createViewStore } from '@xsynaptic/plazmoid-player';
import { defaultIcons } from '@xsynaptic/plazmoid-player/icons';
import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

const storage = createLocalStorage('my-site');
const store = createPlayerStore({ storage });

store.getState().configure({ seekSeconds: 15, urls });
document.body.append(
	createPlayer({
		icons: defaultIcons,
		labels: defaultLabels,
		store,
		view: createViewStore({ storage }),
	}),
);
```

`createPlayer` reads its options once, when the root is first added to the page, except the `is*Enabled` options, which apply whenever they are set. The stylesheets need to be loaded by then. Core's README covers `urls` and play buttons on the page.

## Icons and labels

Both are required, so a site ships only its own. `defaultIcons` and `defaultLabels` are the stock sets.

An icon is `{ body, viewBox }`, the shape of Iconify's `iconToSVG()` result. The player wraps the body in an `<svg data-pzm-icon="<name>">`. A part you turn off still needs its icons; stub them with an empty `body`.

## Styling

Import each sheet into one of your layers. The stock tokens go at the bottom, so any token you set wins over them, and the layout goes with your components.

```css
@layer theme, base, components, utilities;

@import '@xsynaptic/plazmoid-player/theme.css' layer(theme.pzm);
@import '@xsynaptic/plazmoid-player/icons.css' layer(theme.pzm);
@import '@xsynaptic/plazmoid-player/player.css' layer(components.pzm);
```

- `player.css` reads the `--pzm-*` tokens without fallbacks, and `theme.css` sets all of them on `pzm-root`. Override them on `pzm-root` too, since the stock value there shadows one set on `:root`. Anything named `--_pzm-*` is internal.
- `icons.css` spaces `defaultIcons`, so leave it out if you bring your own icons.
- Optional, each following its base token until set: `--pzm-waveform-adjacent-base`, `--pzm-waveform-adjacent-peaks`, `--pzm-waveform-adjacent-tint-palette`, `--pzm-current-icon`, `--pzm-current-meta`, `--pzm-volume-lit`, `--pzm-volume-size`, `--pzm-transition` and `--pzm-transition-slow`.
- Sizes are unitless px that scale as rem: `--pzm-button-px`, `--pzm-icon-px` and a `--pzm-icon-px-<role>` per icon role.
- Buttons sit `--pzm-control-gap` apart, measured between their ink. `--pzm-icon-inset` is how much of the viewBox an icon set leaves empty on each side, and a glyph that differs sets its own on its button. `--pzm-icon-shift`, also a share of the viewBox, nudges a glyph whose ink sits off center to the right, taking any count with it. `icons.css` shows both.
- `<pzm-root>` reflects state as `data-*` attributes, such as `data-status` and `data-paused`.
- The play button's loading spinner is plazmoid-ui's busy spinner, so a reduced-motion reset exempts `[data-pzm-essential-motion]`.
- The panel's waveform takes plazmoid-ui's own `--pzm-waveform-*` tokens, set beside the player's; the scope sets its own colours over them. `--pzm-waveform-tint-palette` takes any number of colours, bass end first.
- A waveform theme is a set of token overrides the listener can switch to. `view.getState().setWaveformTheme('magma')` sets `data-waveform-theme="magma"` on `<pzm-root>` and remembers it. Declare each theme on `[data-waveform-theme='…']` with a `--pzm-waveform-tint-palette`. With a `waveformThemes` list, the first is the default and the panel gets a switcher.

```css
pzm-root,
[data-waveform-theme='spectral'] {
	--pzm-waveform-tint-palette: #047857, #6ee7b7;
}

[data-waveform-theme='magma'] {
	--pzm-waveform-tint-palette: oklch(0.3 0.12 300), oklch(0.55 0.2 20), oklch(0.9 0.12 90);
}
```

## Presses

`onPress` receives a `PlayerPress` for each thing the listener did; seeking and volume report nothing.

| `action` | `origin` | Carries |
| --- | --- | --- |
| `play`, `pause` | `bar`, `overlay`, `page`, `tray`, `waveform`, `media-session` | `trackId`; `play` adds `isResume` |
| `next`, `previous` | `bar`, `overlay`, `media-session` | `trackId` landed on |
| `play-track`, `queue-track` | `page` | `trackId` |
| `play-tracks` | `page` | `trackId` started on, `trackIds` |
| `queue-tracks` | `page` | `trackIds` |
| `pick`, `remove` | `tray` | `trackId` |
| `move` | `tray` | `trackId`, `from`, `to` |
| `clear` | `tray` | `trackCount` |
| `shuffle` | `tray` | `isShuffling`, as it now stands |
| `waveform-theme` | `panel` | `theme` chosen |
| `open` |  | `part`: `overlay`, `panel` or `tray` |

## Track menu

Pass `onTrackMenu` and the player draws a "more" button in the bar, the overlay's header and each queue row. A press hands you a `TrackMenuRequest`; the menu is yours.

| Field | What it is |
| --- | --- |
| `trackId` | The track the button acts on |
| `origin` | `bar`, `overlay` or `tray` (every queue row) |
| `anchor` | The `pzm-button` pressed: position against it, set `popup` and `expanded` on it, and focus it again when your menu closes |
| `container` | Append your menu here, a `popover` for preference; anywhere else it is inert under the overlay or closes the queue |
| `signal` | Aborts when your menu has nowhere left to live, or when a `bar` or `overlay` button moves on to another track; close it then |

Light dismiss closes a popover before the click on its button lands, so a second press would open it again: note a pointerdown on `anchor` while the menu is open and skip the reopen that follows, unless the press ends off the button. From React, set the callback through `createPlayer` or a ref, since React 19 binds `on…` props on custom elements as events.

## Site metadata

Tracks and cue points can carry a `metadata` record of your own, such as a BPM; core's README covers its type and parser. `renderTrackMetadata(track, origin)` and `renderCueMetadata(cue, track)` return text or a node to show on each queue row, tracklist row and now-playing line, or `undefined` to show nothing. The cell sits inside the row's button and is read out with it, so keep it to text or non-interactive elements such as `<abbr>`. Style it as `.pzm-row-metadata`.

Under Astro the renderers come from `load()`, but the parsers come from your `startAstroPlayer` function, so the store never takes metadata unchecked. That function loads with the page, so a hand-written guard (about 130 B gzipped) suits it better than a schema library (`zod/mini` is about 5 kB).

## Queue header

`queueHeader({ shuffle, clear, container, signal, store })` returns the nodes the queue's header shows, in order; without it the header shows Shuffle and Clear. `shuffle` and `clear` are the stock buttons, and they work wherever you put them. Append any popover to `container`, and remove what you added when `signal` aborts. Return fresh nodes on every call, since the overlay draws its header again as its layout changes. Under Astro it comes from `load()`.

```ts
queueHeader: ({ clear, shuffle, signal, store }) => {
	const sort = document.createElement('button');

	sort.textContent = 'Sort by BPM';
	sort.addEventListener(
		'click',
		() => {
			const { queue, setQueueOrder } = store.getState();
			const sorted = [...queue].sort(
				(left, right) => Number(left.metadata?.bpm ?? 0) - Number(right.metadata?.bpm ?? 0),
			);

			setQueueOrder(sorted.map((track) => track.queueId));
		},
		{ signal },
	);

	return [shuffle, sort, clear];
},
```

## Panel controls

`panelControls({ zoomOut, zoomIn, container, signal, view })` returns what the top right of the waveform panel shows, in order; without it the panel shows the zoom buttons. The `zoomOut` and `zoomIn` it hands you work wherever you put them. The panel clips its content, so put any popover in `container` and remove it when `signal` aborts. The panel calls this each time it opens, so return new nodes. Under Astro it comes from `load()`.

```ts
panelControls: ({ signal, view, zoomIn, zoomOut }) => {
	const magma = document.createElement('button');

	magma.textContent = 'Magma';
	magma.addEventListener('click', () => view.getState().setWaveformTheme('magma'), { signal });

	return [magma, zoomOut, zoomIn];
},
```

## Astro's client router

Render a persisted host on every page and start the player from its script:

```astro
<div data-pzm-host transition:persist="player"></div>

<script>
	import { startAstroPlayer } from '@xsynaptic/plazmoid-player/astro';
	import { defaultIcons } from '@xsynaptic/plazmoid-player/icons';
	import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';
	import stylesheetUrl from '../styles/player.css?url';

	startAstroPlayer('my-site', () => ({
		player: { icons: defaultIcons, labels: defaultLabels },
		seekSeconds: 15,
		stylesheetUrl,
		urls: () => urls,
	}));
</script>
```

The first argument namespaces the player's storage. `stylesheetUrl` points at your own sheet with the imports from Styling. The player loads on the first press or idle moment and replays any press made meanwhile. A `<script type="application/json">` in the host reaches your function parsed, as its second argument; escape `<` in it. An optional `load()` resolves to `onPress`, `onTrackMenu`, `queueHeader`, `panelControls`, `renderTrackMetadata`, `renderCueMetadata`, `onReady` and `onEvent` hooks; errors go to `reportError`.

`preferences` takes a `PreferenceAdapter` to keep preferences somewhere other than `localStorage`; `createLocalPreferences(storage)` is the default. Outside Astro, pass its `load()` to both stores and call `bindPreferences`.
