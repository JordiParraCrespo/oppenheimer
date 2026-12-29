# @oppenheimer/landing — Agent Instructions

The public landing page, a static Astro site of its own.

> Read the root [`CLAUDE.md`](../../CLAUDE.md) first for repo-wide conventions.

## Layout

```
src/pages/                # index, 404, robots.txt
src/layouts/BaseLayout    # head, theme script, header and footer
src/components/sections/  # the page's sections, one file each, in index.astro's order
src/components/common/    # header, footer, links, the theme switch
src/components/seo/       # head tags and JSON-LD
src/config/site.ts        # the site's name, the repository's links, the console's links
src/assets/console/       # the console's screenshots: <shot>-light.webp and <shot>-dark.webp
tests/                    # what the built pages must hold
```

## Rules

- **No framework in the browser.** React only draws the design system's marks
  while the site is built. Never write a `client:*` directive: use HTML
  (`<details>`), or a small `<script>` in the component.
- **The look is the design system's** ([`frontend-ui.md`](../../.agents/rules/frontend-ui.md)): its tokens and classes, and
  `buttonVariants` for a button that is a link. A component of the system that a
  page starts to draw goes in the `@source` line of `src/styles/global.css`, or
  its classes are missing.
- **The copy is `packages/translations/en/landing.json`**, English only, and
  says only what the user guide says is built. Words the console has too (Sign in,
  Create account, the footer) come from its catalog, `en/browser.json`.
- **A screenshot is the real console** with example data, in both themes, with
  nothing drawn over it. Its text for screen readers is `shots` in the copy.
- Links into the console come from `consoleLinks`, never a path: the console is
  at another address.
- `astro` and `@astrojs/react` are pinned to the last versions that run on the
  Node the root `package.json` asks for. `@astrojs/check` and
  `@astrojs/language-server` are pinned too: the later ones need a package that
  pnpm leaves out of a checkout installed before.
