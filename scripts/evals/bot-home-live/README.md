# Bot home, live

The spike's promise (`../bot-home/`) through the real path: a bot set to
`host` gets its turns from the API over a real runner's link; the runner lays
out its home, writes its manual and documents, runs Claude Code there and
commits the home after each turn.

```bash
node scripts/evals/bot-home-live/run.mjs --runner <binary> [--as <user>] [--provider glm] [--key <key> | --key-env <VAR>] [--guest-only | --move-only]
```

It needs the local stack up (`node scripts/stack/stack.mjs up`), a runner
built from the branch (`cd apps/runner && go build -o <binary> ./cmd/runner`),
`claude` on the host user's PATH, Python and `uv`, and a key for the
provider (the default placeholder works where a proxy adds the real one).
Claude Code will not skip its permission prompts as root, so a root shell
names another account with `--as`; the runner runs as it, in its home
directory. `--guest-only` runs task 0 and the guest's task, `--move-only` task 0 and the move. A run takes about ten minutes and writes
`.evals/bot-home-live/<stamp>/` (the runner's log, each turn, the home's
files and commits, `results.json`). A green run records itself for the
verification guard.

| Task | Asked | Passes if |
|------|-------|-----------|
| 0. The home | A first hello | `<workspace>/bots/<id>/` with `.oppenheimer/meta.json` naming the bot; `AGENTS.md` lays the home out and `CLAUDE.md` links to it; `USER.md` carries the person's About you; `SOUL.md`, `INSTRUCTIONS.md` and `MEMORY.md` are there; its git, outside the home, has a `turn <id>` commit; no `.git` inside |
| 1. Build | The spike's weekly invoice report, in the same chat | A project with tests, `bin/invoice-report`, a skill; projects and skills committed, `files/` not |
| 2. Correct output | (task 1's report) | Rows per client right; each invoice listed once |
| 3. Reuse | Clear history, a late export, "run the report again" | Only the late invoice is new; no program rewritten; faster than the build; a commit per turn |
| 8. A home moves | Leave a word in `state/`; the home host is switched to a second runner with its own home and workspaces, the first stopped; "what word is there?" | The word, the programs and every earlier commit are in the moved home, the turn there adds a commit, and the bot reads the word back |

## Results, 2026-12-15 (GLM 5.4, medium effort)

Run 4 passed every task: build 260 s, reuse in a fresh conversation 26 s
with no program changed. Run 3 failed only "no program rewritten": its
program refused the late export's file name and the bot fixed it, with a
test. Runs 1 and 2 are why a host turn now says it is working and why the
eval names an effort (`product/design/bots/bot-homes.md`, Slice 2).

What it does not cover yet: jobs (slice 3) and Oppenheimer's own tools on
the host (slice 4); token counts, which the conversation does not report per
turn, so reuse is measured in seconds.
