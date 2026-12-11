# AGENTS.md

Add to this file only what an agent can't infer from the code and config.

## Context

- `.claude/glossary.md` holds the vocabulary for the player and the controls; read it before naming anything. Pick the most accurate name for a new thing even when the glossary already has the word: give the new sense its own entry, and ask when both senses could be meant in one place
- `.claude/` is gitignored and holds plans and notes; only a plan with `status: ready` is open work
- Everything tracked is public: name no person and none of our other projects in code, comments, fixtures, docs, changesets or commit messages

## Packages

- Every public name carries the `pzm` prefix: tags, classes, custom properties, data attributes, the CSS layer, storage keys and page attributes
- A control holds what is true for any host: its gestures, keys, ARIA and drawing. The player holds its wiring, words, layout between controls and its own decoration. A workaround in the player for a control's behaviour is a bug in the control
- `packages/plazmoid-ui/AGENTS.md` holds the rules for the controls and the root `playground/`; read it before working in either
- Shipped code runs from Chrome 111, Safari 16.4 and Firefox 128, the root `browserslist`. CSS is written for that floor: where an older function, unit or property does the same job, use it; a newer one with no equal goes on `aboveFloor` in `stylelint.config.ts`, with what an older browser loses
- Each package's `tsconfig.shipped.json` type-checks shipped source without the newer globals the tests get; a failure there means shipped code uses something the build target lacks
- Each workspace declares every package it imports, at a `catalog:` version when another workspace shares it. Knip accepts an import the root declares, so nothing catches one that leans on the root

## Checks

- Lefthook is the gate and there is no CI: `pnpm check` reports, `pnpm fix` autofixes then rechecks. The gate is green, so anything it reports is yours
- Some files have a formal model in `verify/models/`. Before changing a file, `grep -rl <path> verify/` shows whether a model names it; if one does, keep the model in step and run `pnpm check-models` (needs Docker)
- The player's Playwright projects run on demand: `pnpm test-e2e-player` synthesizes its audio fixtures with ffmpeg, builds, then runs them. Run it after changing core's `engine/`, `store/` or `page-controls.ts`, or anything the player renders; the page they drive is the playground's `/player/`
- `pnpm check-perf` runs on pre-push, after `astro check`: the `.size-limit.json` budgets and the `@trace` Playwright specs, which assert counts from a Chrome trace, never durations. Raise a budget in the change that grows it

## Tests

- A test earns its place by failing on a plausible bug. One that reads back template markup, or restates a constant as a table, fails only when someone edits that line
- Unit tests run in happy-dom, which has no layout, layered styles or canvas: test geometry as pure functions and mock `getBoundingClientRect` for pointer maths
- Shipped code targets the browser floor alone; the root `vitest.*.ts` setups fake what happy-dom lacks
- An unasserted `console.warn` or `console.error` fails a unit test; a test that warns on purpose spies on the method and asserts each message
- Test files share workers, so one that asserts a first registration or a warn-once, registers tags from `dist`, or uses `vi.mock` is named `*.isolated.test.ts` to get a fresh one
- E2E covers only what needs a real engine: trusted input, computed CSS, focus, forced colours, forms
- `pnpm stryker-file <file>` audits a pure module's tests in core, the player or plazmoid-ui, property tests above all, when the module is written or reworked. Read the survivors, not the score, and confirm one with `pnpm stryker-confirm <file>:<line>-<line>` before writing a test for it

## Visual checks

When a person needs to judge how something looks, show it to them live in the playground (the player is on `/player/`) and give them the URL. To check your own work, take one look at the running page in a single browser; when the right appearance can be stated as a fact (a size, a colour, an edge), assert it in an e2e test instead.

## Releases

- Pre-1.0: break APIs freely, with no compatibility shims or migration notes
- We publish only for our own sites, so keep release work light: one changeset per package, a sentence or two, edited in place by later changes rather than joined by new files. A host's rename list goes in a plan, not the changelog
- The operator commits the version bump and publishes, through `pnpm release`
