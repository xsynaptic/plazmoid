# @xsynaptic/plazmoid-player

The interface for the Plazmoid audio player: a bar with a queue tray, a waveform panel, a scope and a full-screen view on phones, built from custom elements on [sonic-ui](https://www.npmjs.com/package/@xsynaptic/sonic-ui). Playback is [`@xsynaptic/plazmoid-core`](https://www.npmjs.com/package/@xsynaptic/plazmoid-core).

## Usage

Install with its peers, `@xsynaptic/plazmoid-core` and `@xsynaptic/sonic-ui`.

```ts
import { createPlayerStore } from '@xsynaptic/plazmoid-core';
import { createPlayer, createViewStore } from '@xsynaptic/plazmoid-player';
import { defaultIcons } from '@xsynaptic/plazmoid-player/icons';
import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

const store = createPlayerStore();

store.getState().configure({ seekSeconds: 15, urls });
document.body.append(
	createPlayer({ icons: defaultIcons, labels: defaultLabels, store, view: createViewStore() }),
);
```

`createPlayer` reads its options once, when the root is first added to the page. The stylesheets need to be loaded by then. Core's README covers `urls` and play buttons on the page.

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

- `player.css` reads the `--pzm-*` tokens without fallbacks, and `theme.css` sets all of them. Anything named `--_pzm-*` is internal.
- `icons.css` spaces `defaultIcons`, so leave it out if you bring your own icons.
- Optional, each following its base token until set: `--pzm-current-icon`, `--pzm-current-meta`, `--pzm-dial-focus`, `--pzm-dial-lit`, `--pzm-dial-size`, `--pzm-progress-played`, `--pzm-transition` and `--pzm-transition-slow`.
- Sizes are unitless px that scale as rem: `--pzm-button-px`, `--pzm-icon-px` and a `--pzm-icon-px-<role>` per icon role.
- Buttons sit `--pzm-control-gap` apart, measured between their ink. `--pzm-icon-inset` is how much of the viewBox an icon set leaves empty on each side, and a glyph that differs sets its own on its button. `--pzm-icon-shift`, also a share of the viewBox, nudges a glyph whose ink sits off center to the right, taking any count with it. `icons.css` shows both.
- `<pzm-root>` reflects state as `data-*` attributes, such as `data-status` and `data-paused`.
- A running loading ring carries `data-pzm-essential-motion`, so a reduced-motion reset can exempt it.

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
| `open` |  | `part`: `overlay`, `panel` or `tray` |

## Astro's client router

Render a persisted host on every page and start the player from its script:

```astro
<div data-pzm-host transition:persist="player"></div>

<script>
	import { startAstroPlayer } from '@xsynaptic/plazmoid-player/astro';
	import { defaultIcons } from '@xsynaptic/plazmoid-player/icons';
	import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';
	import stylesheetUrl from '../styles/player.css?url';

	startAstroPlayer(() => ({
		player: { icons: defaultIcons, labels: defaultLabels },
		seekSeconds: 15,
		stylesheetUrl,
		urls: () => urls,
	}));
</script>
```

`stylesheetUrl` points at your own sheet with the imports from Styling. The player loads on the first press or idle moment and replays any press made meanwhile. A `<script type="application/json">` in the host reaches your function parsed, as its second argument; escape `<` in it. An optional `load()` resolves to `onPress`, `onReady` and `onEvent` hooks; errors go to `reportError`.
