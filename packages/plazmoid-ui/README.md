# @xsynaptic/plazmoid-ui

Native custom elements for audio interfaces. Each control renders in the light DOM, themed with `--pzm-*` tokens (CSS custom properties). No framework, no runtime dependencies.

The controls the Plazmoid player is built from. Until 1.0 any release may break the API, and the changelog describes what each one changed. This README holds setup and the contracts every control shares; for the rest, read the package:

- Properties and methods: `dist/dev/elements/<control>.d.ts`. Every attribute has a property of the same name in camel case.
- Tokens and their defaults: `dist/styles/<control>.css` and `dist/styles/material/`, where each token is read as `var(--pzm-…, default)`.
- Working markup for every control: `playground/src/components/specimens/` in the repository.

## Setup

Install `@xsynaptic/plazmoid-ui`. The player, `@xsynaptic/plazmoid-player`, takes it as a peer, so a site with both installs it once, beside the player.

```js
import '@xsynaptic/plazmoid-ui/define';
```

```css
@layer base, pzm, components;

@import 'reset.css' layer(base);
@import '@xsynaptic/plazmoid-ui/controls.css';
@import '@xsynaptic/plazmoid-ui/themes/slate.css';
```

```html
<body class="pzm-theme-slate">
	<pzm-dial aria-label="Cutoff" value="40"></pzm-dial>
</body>
```

- Every sheet sits in the `pzm` layer. A rule outside any layer beats every layered one, so an unlayered reset strips padding, borders and type from the controls: import a reset into a layer declared before `pzm`, and keep your own rules in one declared after.
- A theme sheet does nothing until its class, `pzm-theme-<name>`, is on an ancestor. The themes are `slate`, `amber`, `ivory`, `lime` and `flat`. With no theme a control is bare, drawn in the text colour around it.
- `./define` registers every control and `./define/<control>` registers one. A waveform or wave strip registered on its own draws without its tint until you also import `./define/wave-tint`. `.` exports the classes and registers nothing. `./element` exports the base element and template helpers the controls are built on, for elements of your own.
- Under a bundler that sets the `development` condition, as Vite's dev server does, the controls warn in the console about a missing sheet, a reset, a box property on a host and a child they do not use. Read the console before debugging.
- jsdom is unsupported: it has no `slot.assign()` (checked on 31.0.1), so most controls throw as they connect. Test in happy-dom or a real browser.

## Contracts

- The host is `display: contents` and the control is an element inside it. Each host that draws a control writes `data-pzm-element` as it connects, naming its control (`dial`, `meter`), so a style can find a host whatever its tag. A width, margin or transform on the host does nothing: size a control with its token (`--pzm-dial-size`, `--pzm-slider-length`), set on the host or any ancestor, and place it with its parent's layout.
- The split is the one host with a box: `<pzm-split>` is inline until given a display, and laying it out is yours.
- Register the classes under their stock tag names (`pzm-dial`, `pzm-split`). The split finds its members by them, so a split under another tag finds none, and the sheets size a control by its tag until it is defined.
- Name every control with `aria-label` or `aria-labelledby` on the host, or with a `<label>` for a form-associated one.
- Every control that holds a value the user sets is form-associated, as a native input is, and that is deliberate: given a `name` it submits, a form reset returns it to its attributes, a disabled `<fieldset>` disables it, and a `<label>` names it. With no `name` it submits nothing. A value control submits its number and a segmented control its value; a latching button, and a switch or toggle with two positions, submit their `value` only while on, as a checkbox does; an XY pad and a region submit two fields (`name.x` and `name.y`, `name.start` and `name.end`). A momentary button and the keyboard are form-associated only so a disabled `<fieldset>` and a `<label>` reach them, and submit nothing; neither do the displays, the envelope or the split.
- A boolean attribute is on when present, whatever its value, so `pressed="false"` latches a button. From a framework pass `undefined`, never `false`.
- A control uses only the children it documents and adds one child of its own. Children it draws are copied, so a copy has none of your listeners; keep them static. Under a hydrating framework, register the definitions once hydration is done (in React, from an effect).
- Events bubble. One that reports a value carries no detail: read the property when one fires. One that reports what no property holds, as a note going down does, carries it in `detail` and is composed, so it is heard outside a shadow root. A control knows nothing about playback, so wire its events to your own state and write the property back.
- A value control fires `input` as its value moves and `change` once when a gesture ends. A drag owns the value: a write to `value` during one is dropped.
- A value control's and the XY pad's `input` and `change` are a `PzmValueEvent`, whose `reason` says what moved the value: `drag`, `tap`, `arrow`, `key`, `entry`, `reset` or `spring`. Check it with `instanceof`, since a native input's events bubble to the same listener; a split member moved by a script's write to another fires a plain `Event`.
- A value control's `readoutShown` says whether its readout is open and on what value, whether or not it draws one, and `pzm-readout` fires when that changes; a host drawing its own readout reads it. A mouse press keeps a hover readout open, and any other press opens it only once revealed.
- `formatValue` and `parseValue` are properties holding functions. Once `parseValue` is set it has to read what `formatValue` writes, or typed entry opens on text it cannot take.
- To show a control without taking input, set `inert` on the host. It leaves the tab order and the accessibility tree and ignores presses, and it keeps its colours and keeps drawing; `disabled` dims it and is announced as disabled.
- A display takes its signal as data, and nothing in the library fetches, decodes or opens an `AudioContext`.
- A state a control sets itself is an attribute on its drawn part, `data-pzm-<state>`, selected as `.pzm-slider[data-pzm-dragging]`.
- The LED, the plate, the ring and the screen have no behaviour, so they are classes on your own elements (`pzm-led`, `pzm-plate`, `pzm-ring`, `pzm-screen`). A control draws no glass of its own: wrap one in a screen for the encased look.

## Theming

A theme is one rule that sets tokens on a class; copy `dist/themes/flat.css` to start one. Tokens, hook classes (`.pzm-dial`), `data-pzm-*` attributes and states are the public surface. Anything starting `--_pzm-` is private and changes without notice.

- Set tokens, not rules on hook classes. If a look needs a hook-class rule, a token is missing.
- A token ending in `-ratio` is a unitless share of the control's size, so one size token scales the whole control. A length token takes any CSS length except a percentage.

## Loading less

`controls.css` loads everything. To load less, import each control's sheet and the material sheets it needs, in any order:

```css
@import '@xsynaptic/plazmoid-ui/material/core.css';
@import '@xsynaptic/plazmoid-ui/material/lens.css';
@import '@xsynaptic/plazmoid-ui/material/groove.css';
@import '@xsynaptic/plazmoid-ui/meter.css';
```

| Sheet           | Needs from `material/`                          |
| --------------- | ----------------------------------------------- |
| `button.css`    | core, cap, well, keycap                         |
| `dial.css`      | core, cap, glass, readout, value, arc, scale    |
| `envelope.css`  | core, glass, readout, reticle                   |
| `keyboard.css`  | core, cap                                       |
| `led.css`       | core, lens                                      |
| `meter.css`     | core, lens, groove                              |
| `number.css`    | core, cap, value                                |
| `plate.css`     | core                                            |
| `region.css`    | core, cap                                       |
| `ring.css`      | core, arc                                       |
| `screen.css`    | core, glass, pane, well                         |
| `segmented.css` | core, cap, well, keycap                         |
| `slider.css`    | core, cap, glass, readout, value, groove, scale |
| `spectrum.css`  | core                                            |
| `switch.css`    | core, cap                                       |
| `ticker.css`    |                                                 |
| `toggle.css`    | core, cap, well, keycap                         |
| `waveform.css`  | core, cap, glass, readout, value                |
| `wavestrip.css` | core, cap, glass, readout, value                |
| `xy.css`        | core, cap, glass, readout, reticle              |

An LED inside a control also needs `led.css`, and a button inside a ring needs `button.css`. Only a missing `core.css` or control sheet is warned about, so check a control that draws wrong against this table.

Tested in current Chrome, Firefox and Safari. Known to work from Chrome 111, Safari 16.4 and Firefox 128; older versions are best effort. No control mirrors for right-to-left. MIT licensed.
