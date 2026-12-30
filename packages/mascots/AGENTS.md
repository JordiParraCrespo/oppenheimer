# @oppenheimer/mascots — Agent Instructions

The bots' plush characters. Read the root [`CLAUDE.md`](../../CLAUDE.md) first,
[`readable-code.md`](../../.agents/rules/readable-code.md) for the TypeScript,
and [`README.md`](./README.md) for the files and how to render one.

## Rules

- **No React here, and no dependency.** The package is pictures, a list and the
  scripts. What draws a character is `Mascot` in the design system, the only
  code that imports this package
  ([`frontend-ui.md`](../../.agents/rules/frontend-ui.md) on where it is used).
- **The characters are ours.** They are drawn from physicists' lore, never
  from another product's mascot, and never a likeness of a real person's face.
- **No clip in git.** They are in the public R2 bucket `oppenheimer-videos`,
  served from `videos.oppenheimer.build`; `clips.json` records each by its hash.
  `assets/*/*.mp4` is git-ignored: `render.py` writes there and
  `pnpm --filter @oppenheimer/mascots clips publish` uploads it. Never delete or
  overwrite a clip in the bucket: a console released before plays it.
- **Only small clips are published.** 256px, H.264, no sound, the index first
  (`+faststart`), under 100 KB: the console loads one for each large face. A
  face's clip is 64px and under 15 KB: a sidebar loads one for each character in it.
  `clipFault` in `scripts/clips.mjs` refuses any other.
- **`src/files.gen.ts` is generated.** Never edit it; `pnpm generate` writes it
  and `pnpm test` fails when it is stale.
- **Nothing in `assets/` is made by hand.** Each file comes out of
  `studio/render.py`, so anyone can make it again. A change to a script that
  changes how a character looks renders its pictures and its clips again, all
  of them: a face that differs from its clip is a bug.
- **A loop ends where it began.** `motion.py`'s `spring` is periodic; use
  `once` only for a mood in `ONE_SHOT`.

## Commands

```bash
pnpm --filter @oppenheimer/mascots generate
pnpm --filter @oppenheimer/mascots clips check     # every clip is in the bucket, byte for byte
pnpm --filter @oppenheimer/mascots test
pnpm --filter @oppenheimer/mascots typecheck
```
