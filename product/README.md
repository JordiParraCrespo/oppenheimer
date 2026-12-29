# Product

What Oppenheimer is, why, and what was decided, kept as notes.
[`brief.html`](brief.html) is the one-page version. How each part works is in
the code and in the `README.md`, `ARCHITECTURE.md` and `AGENTS.md` beside it.

| Where | What it holds |
|-------|---------------|
| [`roadmap.md`](roadmap.md) | The order of what comes next, and the questions it leaves open |
| [`decisions.md`](decisions.md) | Every decision that replaced an earlier one, dated, so nobody is misled by an older note |
| [`research/`](research/README.md) | Reads of other products, measurements and proposals not adopted; the code and captures behind them are in `research/spikes/`. A research note decides nothing |
| [`archive/`](archive/README.md) | The planning notes from before the MVP was scoped; mostly superseded |

## How notes are cited

By path, relative to the note citing it, with `§` for a section:
[`research/auto-mode.md`](research/auto-mode.md) §6. In research
notes, a path in backticks that does not start with `../` is relative to
`product/`. Notes carry no numbers; older lines in `decisions.md` that
name "the MVP decision log" mean its section "The design".

A frame named in a note or a comment (`SessionsConsole.dc.html`, `Tasks.dc.html`)
is from the Claude Design exports the console was first built from. They
were removed on 2026-11-28, once the console had moved past them; read them
in git history at `76f39e946`, under `product/mockups/`.

The design notes, one folder per area under `product/design/`, were removed on
2026-12-28. The decision log, the archive, the research notes and the changelogs
still cite them as `design/…`, because they are history; read those paths in
git history at `5c71d9427`, for example
`git show 5c71d9427:product/design/README.md`.

## Changing a note

- **A decision changes:** add a dated line to [`decisions.md`](decisions.md)
  without rewriting the earlier lines, and keep `brief.html` in sync.
  `scripts/checks/repo/product-sync.mjs` fails a branch that changes the roadmap or
  the archive without both; an edit that changes no decision says so in a
  commit trailer, `Product-Sync: <why>`.
- **A new design:** the pull request that builds it says what it does and why;
  what stays true afterwards goes in the README or `ARCHITECTURE.md` of the
  app or package that holds it.
- **Not yet placed:** a line in [`roadmap.md`](roadmap.md).
- **A read, a measurement or a spike:** a note in `research/` and a row in its
  README; code, benches and screenshots go in `research/spikes/<name>/`.
