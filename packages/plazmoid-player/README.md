# @xsynaptic/plazmoid-player

The interface for the Plazmoid audio player: a bar with a queue tray, a waveform panel, a scope and a full-screen view on phones, built from custom elements on [sonic-ui](https://www.npmjs.com/package/@xsynaptic/sonic-ui). Playback is [`@xsynaptic/plazmoid-core`](https://www.npmjs.com/package/@xsynaptic/plazmoid-core).

## Usage

Install with its peers, `@xsynaptic/plazmoid-core` and `@xsynaptic/sonic-ui`.

```ts
import { createPlayerStore } from '@xsynaptic/plazmoid-core';
import { createPlayer, createViewStore } from '@xsynaptic/plazmoid-player';
import { defaultIcons } from '@xsynaptic/plazmoid-player/icons';
import { defaultLabels } from '@xsynaptic/plazmoid-player/labels';

import '@xsynaptic/plazmoid-player/player.css';
import '@xsynaptic/plazmoid-player/icons.css';
import '@xsynaptic/plazmoid-player/theme.css';

const store = createPlayerStore();

store.getState().configure({ seekSeconds: 15, urls });
document.body.append(
	createPlayer({ icons: defaultIcons, labels: defaultLabels, store, view: createViewStore() }),
);
```

`createPlayer` reads its options once, when the root is first added to the page. Core's README covers `urls` and play buttons on the page.

## Icons and labels

Both are required, so a site ships only its own. `defaultIcons` and `defaultLabels` are the stock sets.

An icon is `{ body, viewBox }`, the shape of Iconify's `iconToSVG()` result. The player wraps the body in an `<svg data-pzm-icon="<name>">`. A part you turn off still needs its icons; stub them with an empty `body`.

## Styling

- `player.css` is the layout. It reads `--pzm-*` tokens with no fallbacks; `--_pzm-*` are internal.
- sonic-ui's rules in `player.css` sit in a `sonic` layer. Name it after your reset's layer, as in `@layer theme, base, sonic, components, utilities;`, or the reset strips the controls.
- `theme.css` sets the stock look's tokens, and `icons.css` the spacing for `defaultIcons`. Replace either by setting the same tokens on `:root` or `pzm-root`.
- Optional, each following its base token until set: `--pzm-current-icon`, `--pzm-current-meta`, `--pzm-dial-focus`, `--pzm-dial-lit`, `--pzm-dial-size`, `--pzm-progress-played`, `--pzm-transition` and `--pzm-transition-slow`.
- Sizes are unitless px that scale as rem: `--pzm-button-px`, `--pzm-icon-px` and a `--pzm-icon-px-<role>` per icon role.
- Buttons sit `--pzm-control-gap` apart by their ink. `--pzm-icon-inset` is the share of the viewBox an icon set leaves empty on each side; a glyph that differs sets its own on the button holding it, and `translate` on `[data-pzm-icon]` moves a glyph alone. `icons.css` is the example.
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
	import stylesheetUrl from '@xsynaptic/plazmoid-player/player.css?url';
	import '@xsynaptic/plazmoid-player/icons.css';
	import '@xsynaptic/plazmoid-player/theme.css';

	startAstroPlayer(() => ({
		player: { icons: defaultIcons, labels: defaultLabels },
		seekSeconds: 15,
		stylesheetUrl,
		urls: () => urls,
	}));
</script>
```

The player loads on the first press or idle moment and replays any press made meanwhile. A `<script type="application/json">` in the host reaches your function parsed, as its second argument; escape `<` in it. An optional `load()` resolves to `onPress`, `onReady` and `onEvent` hooks; errors go to `reportError`.
