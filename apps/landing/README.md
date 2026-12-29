# @oppenheimer/landing

The public landing page: what Oppenheimer does, a screenshot of each part of
the console, and the ways in. A static Astro site in English, scaffolded with
[astro-ignite](https://github.com/JordiParraCrespo/astro-ignite)'s starter and
cut down to one page.

## Running it

```bash
pnpm --filter @oppenheimer/landing dev        # http://localhost:3004
pnpm --filter @oppenheimer/landing build      # dist/
pnpm --filter @oppenheimer/landing typecheck
pnpm turbo run test --filter=@oppenheimer/landing   # builds it, then reads the pages
```

`@oppenheimer/shared` resolves to its `dist/`, so on a fresh clone run
`pnpm --filter @oppenheimer/shared... build` once before `dev`.

## Addresses

Two variables of the root `.env` go in the pages when they are built:

- `VITE_LANDING_URL`: where this site is served, for the canonical link, the
  sitemap and the preview image. The console's `/about` leads there too.
- `FRONTEND_URL`: the console, where Sign in, Create account and the legal
  pages are.

The `Dockerfile` serves `dist/` with nginx and refuses to build without both:

```bash
docker build -f apps/landing/Dockerfile \
  --build-arg VITE_LANDING_URL=https://… --build-arg FRONTEND_URL=https://… .
```

`deploy/dev/README.md`, "The landing page", is how the dev server serves it.

`AGENTS.md` says how it is laid out and how to change it.
