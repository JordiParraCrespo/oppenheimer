# The skill review

After a turn with real work, a bot's own model rereads the conversation and
answers one change to its skills or none (`product/design/bots/bots.md`,
Skills, "Reviewed after a turn"; issue #1342). This eval sends the real
prompt (`domain/prompts/skills/job-review.md`) and the real message
(`composeSkillReviewRequest`) for each case in `cases.json`, reads the
answer with the real `readSkillReview`, and checks it:

- `save` where the work took real effort and comes back, with nothing of
  that one conversation (a version, a pull request's number, a branch) in
  the skill;
- `patch` of the skill that could grow, where saving a narrow second one
  would be the mistake (`extend-not-create`);
- `patch` of the skill the person's correction was about
  (`fix-on-correction`);
- `none` for a one-off, and for a skill the person wrote, even when a step
  of it failed (`leave-persons-skill`): the product refuses that write
  anyway, so the case grades the answer, not the write.

A patch or save must also be one `skillReviewChange` accepts, and its body
must hold (or not hold) the case's words. A case passes on a majority of
runs.

```bash
pnpm turbo run build --filter='@oppenheimer/api^...' --filter=@oppenheimer/evals-sdk   # once
pnpm eval:bot-skill-review                              # every case, 3 runs
pnpm eval:bot-skill-review --case extend-not-create --runs 5
```

`BOT_SKILL_REVIEW_EVAL_MODEL` picks the model (default `claude-opus-5-5`).

## Results

| Date | Model | Prompt | Pass | Notes |
| --- | --- | --- | --- | --- |
