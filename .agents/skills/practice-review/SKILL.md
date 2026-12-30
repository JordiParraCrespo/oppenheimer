---
name: practice-review
description: Have fresh agents review a finished change against what was asked and this repository's own rules, and fix what they find. Run it, unasked, on every change to code, tests, migrations, copy or product notes as soon as it is finished and its own tests pass, before the deslop pass and the commit for its pull request. Also when `pnpm ci:local` fails or a push is refused because the change "has not been checked by a fresh reviewer", or when asked whether a change follows the rules, the practices or the architecture.
---

# Practice review

Most rules here are held by a check that fails. The ones that take judgment
are questions in `scripts/practices/questions/`, and whoever wrote the change
is the worst placed to answer them: they broke the rule because they did not
see it. So agents that did not write it answer them, you fix what holds up, and
one more agent reads your fixes. In a large change some of the first have one job
instead of questions (`scripts/practices/jobs/`): to follow what was asked down
every way in, to find the sentences the change made untrue, the lines no spec
holds, and the rules that two places decide.

It is not the `autoreview` skill, which looks for defects in the committed
branch later on. Both run.

## 1. Run the checks first

`node scripts/checks/repo/practices.mjs --changed`, and fix what it says. A reviewer's
time is not for what a script finds.

## 2. Write the briefs

```bash
node scripts/review/practice-review.mjs --task="$(cat <<'TASK'
<what was asked>
TASK
)"
```

Give the task in the person's own words, whole, with what they added later: a
reviewer lays it beside the change. Between the two `TASK` a shell leaves every
word as it is, and with the `=` a task may begin with a dash. The script's own
messages show the command on one line, as `--task "<what was asked>"`, so that it
is quick to read. In that form a shell runs what the task has in backticks, and
drops the `$5` of "it costs $5".

On a branch cut from another branch, add `--base <that branch>`, and keep it once
that one is merged: what is in `main` by then is left out too. A review with a
`--base` reads only what came after it. `--record` says so as it records, and
names the files with earlier changes. The record does not keep that: say it in its
text, and in the pull request. The rest needs a review too, unless it had one.

The first line that it prints says how large the change is, and since what. When
that is more than you did, the base is wrong: start again with the right one
before an agent reads anything. When it says that the change needs no review, you
are done. Each run starts a new review. It removes the last one's briefs, and
moves your list of what it found (step 4) aside, and says where to.

It may also name files that no question is about. No reviewer answers for
those, so read each again yourself, line by line, beside the task and the rules
of its folder, and say in the record what you found.

## 3. Start the reviewers

One fresh, read-only agent for each brief, all at once. Give each the one
sentence the script printed for it and nothing else: not what you think of the
change, not what you are unsure of. Do not edit the checkout until all of them
have answered.

Where you cannot start another agent, answer the briefs yourself, one at a
time, after everything else, and say so in the record.

## 4. Act on what they found

An answer that leaves out part of what its brief asks for is not finished: send
it back for that. Then open the code behind each finding yourself:

- **It holds up:** fix it, with a test when the fix changes behaviour. Look
  for the same mistake in the rest of your change.
- **It does not:** decline it in one line, with the reason. "It works" is none
  against a rule.
- **No spec holds a line:** add the case, then break the line once and see it
  fail. Leave a line whose break would hurt nobody.
- **A sentence is untrue:** write the true one, and look for its twins: the other
  language, and the copies a command writes from it (`pnpm generate:guide`,
  `pnpm generate:api-client` for `openapi.json`,
  `pnpm --filter @oppenheimer/api generate:prompts` for `prompts.gen.ts`).
- **It goes further than the task**, whether you built it or the finding asks
  for it: take out what nothing uses, build nothing more, and tell the person the
  rest. Further is only what the ticket did not ask for and no rule requires.
  What a rule asks of the change itself is part of the task, however much work it
  is: a write that open screens do not hear of, a limit that two at once can
  pass, a sentence it made false. So is whatever the ticket promises, also where
  the code was wrong before it.
- **The rule is wrong or out of date:** correct the document in this change.
  When it states a decision, tell the person instead, and follow it until they
  answer.
- **The fix would alter the architecture** (a new module, a new edge between
  modules, a table that changes owner, a message on the wire): do not do it in
  silence. Tell the person what was found, what you would do and what it costs.

Keep a list in `.practices/found.md` as you go: a line for each finding, with
what you did about it, or why you left it.

Run the checks and the tests of what you touched again, and
`node scripts/review/tests-prove.mjs` for the lines the fixes wrote.

## 5. Have the fixes read

```bash
node scripts/review/practice-review.mjs --again
```

The fixes are now the part nobody else has read, written last and each with one
finding in mind. About half of what was still wrong in the features we built to
test this step had come in with them. One fresh agent reads what changed since
the review, beside your list. Act on its answer as in step 4 and stop there:
there is no third look, but for a new excuse. More than fixes after it has a
review of its own, and so has a large rest after a small review. The refusal names
the command, with the `--base` where the last reader stopped. Where you cannot
start another agent, answer this brief yourself too, and say so in the record.

For fixes of a few lines it is not asked for. Read them again yourself. A new
excuse is read however small its fix is, and also when it comes after the second
look: an `// allow(…)`, a linter's ignore, a skipped test, a `@NoPolicy(…)`, a
ledger that lets more through, an entry in the list of a check or a spec that the
question `exception-in-a-check-is-true` names, and each line that the settings of a
linter, the import rules, the practices or the questions for reviewers gain, lose or
have in another place or with another indent.

## 6. Record it

```bash
node scripts/review/practice-review.mjs --record "<what the review found and what was done>"
```

Without a record `pnpm ci:local` fails and the push is refused, and a record is
refused while something waits for a reader: it says what, and how to go on. A
record is of the files as they are now, so an edit asks again. Only in
TypeScript, JavaScript, CSS and JSON does an edit to a comment or a reformat keep
it, and a comment that is a new excuse never does. After a small fix or a merge of
`main`, do not review again: record again,
saying what changed since. When it then names files that did not fit with the work
of others, read those once more, since nobody else has seen how they were put
together. `--skip "<why>"` is for a change with nothing to review, as a revert is,
and not for one that is late.

When it says that no review was started on this branch:

- you renamed the branch, or made it after the review: give the same command again
  with the `--started-on <name>` that it shows beside your task;
- it was reviewed in another checkout, as when you take over a pull request whose
  description says so: a review stays on the machine it was started on. With
  only a merge or a small fix since the commit named there, `--skip "<where it was
  reviewed, and what came since>"`. With more than that, start a review.

When it says that the review is of other work, the branch's name was used before, or
hardly a line of what was read is left: start one for this work, with the command
that it names.

The pull request's description always has a `## Practice review`: the commit that
holds what was reviewed and fixed, and each finding you declined, with its reason.
Whoever takes the branch over can see it nowhere else.
