# bdesign skin

Runtime skin for the `bdesign` built-in theme. Loaded by `apps/web/src/fork/designKits.ts`
and applied through `applyThemeCss` only while bdesign is the active theme.

- `tokens.generated.css` — generated from `bignosecss/bdesign`; every custom property is
  prefixed `--bd-`. Do not edit; run `vp run fork:sync`.
- `bridge.css` — maps bdesign onto T3's runtime variables and compact control heights.
- `primitives.css` / `primitives-extra.css` — component skin keyed on `data-slot`/`data-*`.
- `surfaces.css` — app shell, chat, composer, settings, markdown.

Rules:

- Never target Tailwind utility classes; upstream owns them and they change.
- No `@apply`, `@theme`, `@variant`, `@import`, or `url()`; the runtime theme sanitizer
  drops them.
- Use rem sizes so the interface font-size setting still scales the UI.
- Prefer `--bd-*` tokens and the existing `--contrast-*` variables over raw colors.
- Any new `data-slot` selector must exist in `apps/web/src/components/ui`; `vp run
  fork:check` enforces it.
