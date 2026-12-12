# plazmoid-ui

The controls and the root `playground/`, which also holds the player's page. Light DOM, no framework, no runtime dependencies; Astro lives only in the playground.

`.claude/reference/plazmoid-ui/controls.md` (gitignored, so it may be absent) records why each control behaves as it does. Read the control's section before changing a gesture, a default or an ARIA choice that looks arbitrary; it is guidance, and a better reason wins.

## Public surface

Tokens, hook classes, attributes, events and state names are the API. Renaming one, or nesting a hook class differently, breaks someone's theme; call it out in the changeset.

- Themes set public tokens only. When a theme needs a hook-class rule, add the missing token instead.
- Geometry is a ratio of the control's size, so a control scales as one piece; the few absolute lengths are deliberate.
- One light: every directional gradient or shadow derives from `--pzm-light-tilt`. What turns with a control or is radially symmetric stays evenly shaded.
- `.` exports the classes with no side effects; registration lives only in `./define` and `./define/<control>`.

## Design rules

- Drawn parts, styles and ARIA stay in the light DOM; the mirror's shadow root is the only one.
- Layout stays inside the control's box; only focus and the readout popover paint past it, and only a target (`--pzm-target-size`, unset by default; a press control's, or a slider's across its breadth) takes presses past it.
- A touch outside the part that owns a gesture still scrolls the page.
- Forced colours: drawn parts opt out and take system colours; the focusable element stays forced so its outline paints.
- A private value that script or a canvas reads is registered with `@property`; a raw token does not resolve there.
- A control uses only the children it documents, and puts its control back when removed.
- A control draws on connect: until then attributes and properties are held as values, and the drawn parts, form value and states are written in the one render `connect` runs.

## Build gotchas

- Material sheets (`styles/material/`) sit in `pzm.material` and control sheets in `pzm.control`. Every control sheet opens with `@layer pzm.material, pzm.control;`, so sheets load in any order.
- Sheets never import each other, because bundlers duplicate a shared import. Only `material.css` and `controls.css` are import lists.
- Two material sheets never set the same private property on the same class. When one needs a say in another's, it sets a property of its own that the other reads (see `--_pzm-glass-own`).
- A control's material sheets are listed in `sheetMaterial` (`playground/src/scripts/solos.ts`) and in the README table; `solo.spec.ts` fails if the list is short, and `playground/test/sheet-material.test.ts` if the two differ.
- `sideEffects` lists `./src/define*`; without it the built `define` entries come out empty.
- `unbundle: true` in `tsdown.config.ts` emits each module once. The module-level `link` in `value-element.ts` and `region.ts`, the tint slot in `wave-tint-slot.ts`, and every `instanceof PzmValueElement` break if two entries each carry a copy.
- Development-only code sits behind `__DEV__`, never `process.env.NODE_ENV`.
- A `url()` in a declaration that also holds a `var()`, or one reached through a custom property, is parsed again on every style recalculation, so a tile or image goes in a declaration of its own (see `material/pane.css`).

## Checks and tests

- Run `pnpm test-e2e` from the root after changing a gesture, a control's naming, or its drawn parts; reach for `pnpm test-e2e-full` when a change is engine-specific. Both run the playground's Playwright suite and neither is in the gate.
- The phone project runs only tests tagged `@mobile`. A test that depends on touch, viewport width, 3dppx or a pointer that cannot hover carries the tag; when unsure, tag it.
- Firefox and WebKit skip the specs listed in `stylingSpecs` in `playground/playwright.config.ts`. Add a new spec there when it only checks our own styling rules.
- WebKit tests fail at random when someone opens Mission Control on the Mac during a run, because the page is then given the wrong mouse position. The WebKit projects retry for this reason and list the test as flaky. The same test turning up flaky in several runs is a real bug, so run it alone with `--retries 0`.
- Never make a test beat the clock. Pause the animation or fix the time it reads before checking a position, because a busy machine can take seconds between two steps.
- Choose inputs that move the arithmetic: `step` other than 1, `min` other than 0. Listen for `input` and `change` on a parent, as consumers do; bubbling is API.
- A unit test checks a data attribute with `element.dataset.name !== undefined`. In happy-dom `Object.hasOwn(element.dataset, …)` is always false, and the lint autofix `unicorn/prefer-dom-node-dataset` rewrites `hasAttribute('data-…')` into that form.

## README

The package README is written for an agent wiring the library into an app: setup and the contracts every control shares, nothing about one control. A single control's behaviour, however surprising, goes in the changeset; update the README only when a change adds or breaks a contract that crosses controls, or moves a row of its material table.

## Playground

- `@xsynaptic/plazmoid-ui/define` gets a `<script>` of its own ahead of the others; within one entry the bundler can hoist a shared chunk past it.
- Spacing belongs to `Section`, `SpecimenGrid` and `Cell`; a specimen sets only a control's size token, plus a plate's padding or a stereo meter pair's gap. A specimen that fits no existing grid size or cell span is a question for the operator.
- A specimen earns its place by showing something no other on its page shows. Captions name a use (Volume, Cutoff), except in the States group that closes a page.
- `/fixtures/` holds only what a test drives.
- `/player/` imports the built player as a host would; `e2e/player/` drives it as the `player-*` projects, which run only under `pnpm test-e2e-player`. Chromium runs every spec, and the config lists what the other engines and the phone leave out. Its query string picks the setup a spec needs (`src/scripts/player/host.ts`). Its audio comes from a fixture server on a second origin, port 4184 under test and 4185 under `pnpm playground`.
- The lab page (`src/pages/lab/`) is gitignored, so the gate skips it.
- A component styles its own markup in a `<style>` block, the opposite of our usual rule, because the playground never ships. Shared presentation is a component (`Surface`, `Caption`, `PlateTitle`), and `playground.css` holds only the reset, page tokens and theme imports. A fixed token on a control goes in a named class; `style` is only for computed values.
