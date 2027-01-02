---
paths:
  - "apps/nebula-studio-ui/**"
  - "apps/nebula/container/app/**"
  - "apps/nebula/platform/**"
  - "**/*.vue"
---

# UI Theming — the look goes through the theme, on every surface

**We have two looks of our own** (Larry, 2026-12-28), each one theme block:

- **Studio**, in `apps/nebula-studio-ui/src/style.css`, is practical and quiet. The app being built sits on
  white, and everything around it on a warm off-white. Thin lines part the regions. Orange marks what is
  active and the main button. It MUST NOT take drop shadows, heavy frames or large headings.
- **The platform host's pages**, such as login and Home, have theirs in `src/auth/style.css`. A finished
  app's own users meet them beside a look its user-developer chose, so they MUST stay plain.

The commitment and its argument are [ADR-020](../../docs/adr/020-one-theme-per-surface.md); this file is
the MUSTs that load while you edit.

## The rule

**Color MUST come from the daisyUI theme — on every surface:** our own two (`apps/nebula-studio-ui`) and
the apps Studio generates for user-developers. Semantic classes (`bg-primary`, `text-base-content`,
`bg-base-200`, `border-base-300`) MUST be used, and raw Tailwind palette utilities (`bg-blue-500`,
`text-slate-700`) MUST NOT be hard-coded.

To change how something *looks*, you MUST change the theme rather than the markup — set the theme's
color variables in an `@plugin "daisyui/theme"` block (OKLCH preferred; it's what every built-in theme
uses), or change which theme the block declares as `default:` / `prefersdark:`. Same result on screen,
applied everywhere at once. ⚠️ The switch is one choice for the whole surface — the block's `default:` /
`prefersdark:`, or a root-level toggle if one is ever wanted — never a `data-theme` on an element inside it
(next section).

## Where the look is declared

One theme block per surface, worn by every screen of it. What our two share, such as loading daisyUI, is in
`src/base.css`, which MUST NOT set a color of its own. A repair to daisyUI there mixes the theme's, as the stronger
edge on a field does. The platform host's pages have a light theme and a dark one, and follow the
computer's setting. Studio has only a light one. `data-theme` on an element inside the surface MUST NOT
re-select a theme, and markup MUST NOT carry an inline style or a value off the spacing scale. Component classes MUST be the ones the daisyUI in use actually
defines — a class it dropped emits nothing and fails no tier (the ADR's § *Evidence* carries the day
it bit). `npm run audit:classes` (in `apps/nebula-studio-ui`) is the check; it MUST run after touching
markup and after any daisyUI or Tailwind version change. After a change to a theme's colors,
`npm run audit:contrast` MUST pass, and so MUST the scenario `pages-can-be-read`, which measures each text
as a browser draws it.

## Warn, don't refuse

If a user-developer explicitly wants colors hard-coded into markup, you **MUST do it**, but MUST name the
tradeoff once first: those colors stop following the theme, so restyling later means editing every
component, and they won't adapt to light/dark. Say it plainly, once, then follow their decision; you
MUST NOT repeat the warning and MUST NOT refuse — an advisory practice with a documented-exception
override, never a gate (`CLAUDE.md`'s "no foot-guns" principle).

The platform layer of the guidance tree ([apps/nebula/platform/AGENTS.md](../../apps/nebula/platform/AGENTS.md),
§ *Rules for the code you write* — read by the model on every Studio turn) carries this same
**default → redirect → warn-and-proceed** shape. The two MUST be kept in sync when either changes.

## Status

Both surfaces were **clean as of 2026-07-23** — `apps/nebula-studio-ui/src/App.vue` and the generated-app
scaffold (`apps/nebula/container/app/`) use semantic classes only, zero raw palette utilities. This rule
is a ratchet on existing practice, not a cleanup task.

The class-existence sweep is `npm run audit:classes` (above). Sweep for raw palette utilities with:

```sh
grep -rnE '\b(bg|text|border|ring|from|to|via|divide|fill|stroke)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b' apps/nebula-studio-ui/src apps/nebula/container/app/src
```
