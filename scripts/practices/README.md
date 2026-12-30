# Practices

A rule of this repository is held by a **check** that fails when it is broken, or by its **text** alone. A check is worth more, because nobody has to remember it; the text alone is what agents forget. What a script can see in the code is a **practice**, one file in this folder, and `scripts/check-practices.mjs` runs them all.

## Choose

1. **A script can tell from the code alone, and is right nearly every time.** Write a practice. A boundary between folders belongs in dependency-cruiser (the runner's in `apps/runner/internal/arch`) and a table's shape in `apps/api/src/__tests__/schema-rules.ts`, which see more than a practice can.
2. **It takes reading what is around the line.** Leave it to its text, and to whoever reviews the change.

Often a practice holds one half of a rule. Start with the text all the same: a practice names the heading that states its rule.

## A practice

One file, `<id>.mjs`. The comment at the top of `scripts/check-practices.mjs` lists its fields; `nested-ternary.mjs` is a short one to copy.

1. Write it, then read what it finds in the whole tree: `node scripts/check-practices.mjs --only <id> --list`. If one hit in ten is code you would leave as it is, narrow it, or leave the rule to its text.
2. Write `<id>.test.mjs` with `support/harness.mjs`: the code it must find, and the code beside it that it must leave alone.
3. `node scripts/check-practices.mjs --freeze <id>` writes `<id>.ledger.json`, a count for each file that broke the rule before. One hit more in such a file fails. Whoever fixes an old one runs `--shrink`, also where the fix is in another file, such as a spec or a fake. So does whoever moves such a file: its count goes with it. A line that goes into another file by itself is new there, and is mended with the move. A number that a branch raised, or an entry that it added, does not count, unless the branch changes the practice.
4. `node --test scripts/practices/samples.test.mjs` runs every practice over the code in the documents that its `SHOWN` lists, the skeletons first. Mend what yours refuses there too: agents copy it. Another document with code to copy gets a row there.
5. `node --test scripts/evals/frontend-audit/practices.test.mjs` runs them over the cases of the frontend audit's eval. Mend the case, or add `M-practices` to its `mechanical` in `cases.json` where the breach is what it plants.

Whoever is stopped reads `fix`: what to write instead, and a file that does it. Where a practice takes an excuse, the message says by itself how to write one.

## An excuse

Where a practice says `excusable: true`, a line that is right to break it says why, on that line or the one above: `// allow(<id>): <why>`. The reason says what is different about this line. Whoever reviews the change reads each new one.

A hit that no reason can excuse, in a practice where the others can be, is reported with `{ excusable: false }`. `rewritten-migration` does that where the reason above a migration was given for an earlier change of it, and for the first schema, which ran on an empty database. `count-then-insert` does it outside a repository, where the write can always be handed the limit.

## The tests

`pnpm check:practices` runs on every branch: the practices over the whole tree, and the tests that read this repository, such as `samples.test.mjs`. The tests of the tools take minutes, so they run on `main` and on a branch that changes a tool (`isTool` in `scripts/ci/selection.mjs`). They are `pnpm test:practices` for this folder and `stale-sentences.mjs`, `pnpm check:tests-prove` for `tests-prove.mjs`, and `pnpm check:hooks` for the hooks.

A test that asks whether something is still in the repository belongs to the first. Give it a quick file of its own and name that file in `check:practices`. Among the others, the branch that breaks it would pass. The same goes for a test that reads a ledger: many branches change those, so none counts as a tool.

## When a check is wrong

It stops code that is right, lets the wrong code pass, or throws: the run then names it and the file it was on, goes on without it and fails. Fix the check and add the case to its test, in the same change. Never write in a ledger by hand, and never excuse a line to get past a check that is mistaken: it stays mistaken for the next person.

One that finds more than before gets its ledger anew: remove `<id>.ledger.json`, run `--freeze <id>`, and read in the diff that only what it newly finds was added. One that finds less than before fails until `--shrink` has lowered its ledger.

A ledger with a merge conflict in it is the one that you do write in: keep the entries of both sides, the higher number where they differ, then run `--shrink`.
