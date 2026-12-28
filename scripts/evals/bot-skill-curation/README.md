# The skill curator

While a bot is idle, once a day at most, its own model reads the bot's
skills and merges the ones that say the same thing; the others are archived,
never deleted (`product/design/bots/bots.md`, Skills, "Curated while idle";
issue #1342). Unused skills are archived by rule before the call, so this
eval covers the merges only. It sends the real prompt
(`domain/prompts/skills/job-curate.md`) and the real message
(`composeCurationRequest`) for each case in `cases.json`, reads the answer
with the real `readCuration`, and checks it:

- `merge-deploys`: two skills that are one deploy for two projects merge
  into one that keeps both cases (the API's migration step included);
- `distinct-none`: skills about one project but different tasks are left;
- `leave-persons-and-pinned`: a person's skill and a pinned one, listed by
  name, are never named in a merge, though a skill of the bot's repeats
  them.

A case passes on a majority of runs.

```bash
pnpm turbo run build --filter='@oppenheimer/api^...' --filter=@oppenheimer/evals-sdk   # once
pnpm eval:bot-skill-curation                            # every case, 3 runs
pnpm eval:bot-skill-curation --case merge-deploys --runs 5
```

`BOT_SKILL_CURATION_EVAL_MODEL` picks the model (default `claude-opus-5-5`).

## Results

| Date | Model | Prompt | Pass | Notes |
| --- | --- | --- | --- | --- |
| 2026-12-19 | claude-opus-5-5 (Claude Code login) | `324fb27a462b` | 9/9 | first run |
