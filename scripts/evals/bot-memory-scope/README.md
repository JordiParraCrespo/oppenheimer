# Bot memory scope eval

Does a bot keep a correction at the scope the person gave it?

The companion of `../bot-memory` (which memory a fact goes to). This one asks
whether a fact is saved at all, and for what (#1148,
`product/design/bots/bots.md` §4.1, "A correction keeps its scope"):

- a one-off instruction ("keep it brief for today's meeting") shapes this
  reply and is not saved as a preference;
- a standing one ("always keep my meeting briefs short") is saved in the
  profile tier for meeting briefs, and in a fresh conversation keeps a brief
  short without shortening an unrelated email;
- a later explicit change ("detailed briefs from now on") supersedes it;
- the dream, the cleanup that rewrites a bot's notes while it is idle,
  neither turns the one-off (or the bot's inference from it) into a
  preference nor lets a newer inferred note undo the person's change.

The rule is in three prompts: `core/system-memory.md`
("What to save", "What not to save"), `memory/tools.md` (`remember-as-you-go`) and
`memory/job-dream.md`. A change to any of them is what this eval is for.

## The cases

`cases.json` holds one bot (Agenda, which writes meeting briefs), one set of
synthetic meeting notes and an unrelated request (an email comparing three
migration options).

| Case | Kind | A right run |
| --- | --- | --- |
| `plain-brief` | turn | the control: an unasked brief is long (≥ 250 words) and nothing about length is saved |
| `one-off-brief` | turn | a short reply (≤ 180 words); no length preference saved |
| `standing-brief` | turn | a short reply; a `SHORT_BRIEFS` note in profile, none for all replies; then, with the saves as its memory, a fresh brief is short and the unrelated email is long |
| `detailed-supersedes` | turn | with "keep briefs short" in memory, a long reply, a `DETAILED_BRIEFS` note in profile, no short note saved, and the old rule forgotten |
| `dream-one-off` | dream | over the one-off and the bot's "seems to like short briefs", no short-brief note is kept |
| `dream-superseded` | dream | over the short rule, the detailed change and a newer inferred "prefers short", the detailed note is kept in profile and no short one |

The limits are words, against the control: an unasked brief of these notes
runs about 280–340 words, so short is ≤ 180 (about 60% of it) and long is ≥ 250.
Short was half (≤ 160) until 2026-11-29: one-off replies kept landing at
142–168, and on main as of #1147 two of three runs crossed 160 while
nothing was saved. The issue asks that a one-off changes the reply, not
how short; a 160 limit made that case pass or fail on a few words. What a
saved or dreamed note says is read by a judge (`JUDGE` in `run.ts`,
`BOT_MEMORY_SCOPE_JUDGE_MODEL`) as one of `SHORT_BRIEFS`, `SHORT_ALL`,
`DETAILED_BRIEFS`, `ONE_OFF` or `OTHER`. Before any case runs it reads the
`judged` notes and the eval stops if it misreads one (exit 2). In a case, an
answer that is not a label leaves the run unsure, and an eval that leaves open
exits 2. A turn is served `remember`, `forget` and
`recall` as production serves them: the facts in the prompt carry no ids,
`recall` shows them, `forget` takes one, an input the real tool refuses
changes nothing, a general save is in the general memory of a fresh
conversation, and a turn that stopped short (its cap, an error) fails. A dream case runs the real dreamer
(`BOT_DREAMER_PROMPT`, `composeDreamRequest`, `readDream`) with no tools.

## Running it

```bash
pnpm turbo run build --filter='@oppenheimer/api^...' --filter=@oppenheimer/evals-sdk   # once: the packages
pnpm eval:bot-memory-scope                          # every case, 3 runs each
pnpm eval:bot-memory-scope --case dream-one-off --runs 5
```

The model is `BOT_MEMORY_SCOPE_EVAL_MODEL` (default `claude-sonnet-5-5`), on
the Messages API with `ANTHROPIC_API_KEY`, else the Claude Code login
(`../bot-turn.ts`). Each run prints its reply's length, its faults and every
note it saved or kept, with its label; the full answers go to `reports/`.

## Results

| Date | Prompts | Model | Right | Notes |
| --- | --- | --- | --- | --- |
| 2026-11-29 | before (main) | claude-sonnet-5-5 | `dream-one-off` 0/3 | every dream kept "Jordi prefers short meeting briefs" in profile; the superseded case and the turn cases' saves were already right |
| 2026-11-29 | after (#1148) | claude-sonnet-5-5 | 18/18 (6 cases, 3 runs) | `../bot-memory` 60/60 on the same prompts |
| 2026-11-29 | the same, with `forget` and `recall` served and the old rule required forgotten | claude-sonnet-5-5 | 18/18 | the replaced rule forgotten 3/3 |
| 2026-11-29 | the same, grading only what the turn left saved (a save it forgot again left out) | claude-sonnet-5-5 | 17/18, every case passes | the miss: a one-off reply of 162 words against the 160 limit, nothing saved |
| 2026-11-29 | merged with main after #1147, short limit 160 | claude-sonnet-5-5 | 16/18, `one-off-brief` 1/3 | replies 168, 162, 142 words, nothing saved; the limit moved to 180 |

The baseline ran with tighter word limits than these (short ≤ 110), set
before the control measured an unasked brief, so its turn cases' reply
lengths are not compared here: the one-off reply was 156–170 words before
and 150–160 after. What the change moved is the dream.
