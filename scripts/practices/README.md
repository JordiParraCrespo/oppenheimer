# What holds each rule

A rule of this repository is held by a **check** that fails when it is broken, by a **question** that a fresh reviewer answers about each change it touches, or by its **text** alone. A check is worth most, because nobody has to remember it; the text alone is what agents forget. `scripts/checks/repo/rules-held.mjs` says which of them holds each heading of the rule documents, and `scripts/checks/repo/rules-held.test.mjs` fails when a heading has none, when nobody said how much of it is held, or when a long text stands under a document's title, where no line can speak of it.

```bash
node scripts/checks/repo/rules-held.mjs          # how each document is held
node scripts/checks/repo/rules-held.mjs <file>   # its headings, what holds each, and what is left
```

## Choose

1. **A script can tell from the code alone, and is right nearly every time.** Write a practice. A boundary between folders belongs in dependency-cruiser (the runner's in `apps/runner/internal/arch`) and a table's shape in `apps/api/src/__tests__/schema-rules.ts`, which see more than a practice can.
2. **It takes reading what is around the line.** Write a question.
3. **Neither.** Write in `held.json` why not.

Often a practice holds one half and a question asks the other. Start with the text all the same: a practice and a question both name the heading that states the rule.

## A practice

One file, `<area>/<id>.mjs`, with its test and its ledger beside it:

| Area | What its practices are about |
| --- | --- |
| `api/` | the API's layers, ports, events, jobs, settings, time, ids, logs and calls to vendors |
| `http/` | what the API takes and answers: controllers, DTOs, contracts, errors |
| `database/` | what a repository runs: statements, tables and migrations |
| `console/` | what people see: screens, controls, state, forms and copy |
| `tests/` | specs and fakes |
| `code/` | any code: types, names, numbers, comments, copies, and what is listed of it |

A practice that fits two goes beside the one most like it. No two have one name, whatever their areas. One may move with its test and its ledger: what main counted is found by the name.

The comment at the top of `scripts/checks/repo/practices.mjs` lists its fields; `code/nested-ternary.mjs` is a short one to copy.

1. Write it, then read what it finds in the whole tree: `node scripts/checks/repo/practices.mjs --only <id> --list`. If one hit in ten is code you would leave as it is, narrow it, or write a question instead.
2. Write `<id>.test.mjs` with `support/harness.mjs`: the code it must find, and the code beside it that it must leave alone.
3. `node scripts/checks/repo/practices.mjs --freeze <id>` writes `<id>.ledger.json`, a count for each file that broke the rule before. One hit more in such a file fails. Whoever fixes an old one runs `--shrink`, also where the fix is in another file, such as a spec or a fake. So does whoever moves such a file: its count goes with it. A line that goes into another file by itself is new there, and is mended with the move. A number that a branch raised, or an entry that it added, does not count, unless the branch changes the practice.
4. `node --test scripts/practices/samples.test.mjs` runs every practice over the code in the documents that its `SHOWN` lists, the skeletons first. Mend what yours refuses there too: agents copy it. Another document with code to copy gets a row there.
5. `node --test scripts/evals/frontend-audit/practices.test.mjs` runs them over the cases of the frontend audit's eval. Mend the case, or add `M-practices` to its `mechanical` in `cases.json` where the breach is what it plants.

Whoever is stopped reads `fix`: what to write instead, and a file that does it. Where a practice takes an excuse, the message says by itself how to write one.

## A question

An entry in `questions/<area>.json`:

```json
{
  "id": "<what is true when the rule holds>",
  "rule": "<file>#<Heading>",
  "paths": ["apps/api/src/**/!(*.spec).ts"],
  "adds": ["\\b(claim|release)\\w*\\(|acquireLock", "\\b[lL]ease(d|Until)?\\b"],
  "ask": "For each claim, list how the work behind it can end. Is it given back at each end where the work was not done?"
}
```

It is asked when a changed file matches `paths` and, where there is an `adds`, gains a line that matches it, or, where there is a `takesOut`, loses one that matches that. Each of the two is one pattern or a list of them, and a line has to match one. A pattern has one theme and at most 100 characters, not counting what it leaves out (`(?!…)`): in one long string no diff shows what somebody added. Each choice in a glob's braces has to match a file that is there, and each pattern a line in a file of its `paths`, or the question is quietly never asked (`questions.test.mjs`). For a pattern that no line matches yet, write one that it is for into `MADE_UP` there. A word in a pattern that nothing says yet may stay, for the change that says it first.

A question about a decision that any words can make has no pattern: which layer a piece is in, where a rule is made, whether two clients give the same answer. Whatever list of words these questions had, a line went by it in others. `ASKED_OF_ANY_CHANGE` in `questions.raised.test.mjs` names them, with the kinds of file that each has to be asked about. A new question on architecture, with a pattern or without, gets its row in `questions.architecture.test.mjs`: one file of every kind that it names. One on the console goes into one of the two lists of `questions.raised.test.mjs`: what a module draws, or all of its code. A pattern is for a rule about something that has a name, such as a lease or a clock, and for a decision that always leaves the same word behind, such as an import from another module. Before you narrow a question with one, count the changes that it would spare a reviewer: for most of these it was few.

A question without a pattern is asked about any change to its files, that of a comment and a line that goes too. For one that has a pattern, these lines count:

- One with nothing but a comment on it counts only with `"inComments": true`, for a question about comments, such as the one on excuses.
- What a line that goes was there for is asked of every change to code, by `line-that-went-is-not-missed`. Another question needs a `takesOut` where its own rule is broken by deleting and it asks for something else then, as with a test or an import rule. `"takesOut": true` holds the line that goes against the patterns of `adds`. After a review a line that has another place or indent by now counts too, since in a linter's settings those can change what it says.
- A ledger or a budget (`-budget.json`) counts as gaining one when it lets more through than it did: a lower number, or an entry that moved with its file, raises nothing. Any other file that a tool wrote raises no question, since no reviewer is shown it.

`ask` names what to find and what to compare it with, so that nobody can say yes without looking. It has at most a hundred words, because a sentence for each hole that was ever found makes a list that nobody works through. Do not ask what a check answers. A reviewer with fifteen questions looks and one with forty ticks, so join two that lead to the same lines.

`node scripts/review/practice-review.mjs` writes the briefs, each named after what is in it. Small areas share one (`api+console.md`), and a large area has two (`api-1.md`). The command that shows a reviewer the change leaves out what a tool wrote, by the list in `.agents/hooks/file-kinds.mjs` (`isGenerated`), and the brief says how to see it. A ledger that lets more through stays in.

Code that no question is about is not passed over in silence: the script names those files for the author to read again, and the push waits for the record as it does for a review. What can go unread is listed in `.agents/hooks/verification.mjs` (`hasToBeRead`), and a kind of file that nobody listed counts as code. A new app, or a new folder of code in one, belongs in the `paths` of each question that `ASKED_OF_ALL_CODE` in `questions.test.mjs` names, and the test there fails until it is.

## A job

A question deserves a job when its reviewers keep answering `holds` and it does not hold: the answer takes a search through the whole change and beyond it, and one question of fifteen does not get that. In a change that adds enough code (`LEAST_CODE_FOR_JOBS` in `scripts/review/practice-review/reviewers.mjs`) one reviewer then makes that search and does nothing else. In a smaller one the question is asked beside the others, so its `ask` stays whole.

1. Write `jobs/<job>.md`, and `"job": "<job>"` in each question it answers. Questions that take the same search share one, and the text does not repeat which they are.
2. Say in one sentence what the reviewer looks for. Then say how: what to write down first, which words to search for, what proves nothing, and the places where it was found before. Whoever is told only what should be true looks where the author looked.
3. Say what others look for and this one leaves out, and give the answer a shape in which a place that was not looked at shows.
4. `{{change}}` becomes what every reviewer is told of the change, and has to be there. `{{sentences}}` becomes the list of `scripts/review/stale-sentences.mjs`.
5. Give it to a fresh agent on a finished change whose faults you know, and count what it finds.

The second look, `jobs/the-fixes.md`, is a job that no question names. It is for the one agent who reads what the author changed after the review, and `node scripts/review/practice-review.mjs --again` writes its brief. (The review step needs git 2.38 or newer.) Beside `{{change}}` it has parts of its own:

- `{{found}}`: the author's list of what was found and what they did about it, `.practices/found.md`.
- `{{since}}`: the command that shows what is new. It compares two copies of the checkout, the one that the review read and one made for the second look, and leaves out what a tool wrote. What the branch has taken in of others since, as with a merge of `main`, is merged into the first copy too, so it does not show.
- `{{documents}}`: the documents that rule those files (`documentsFor` in `.agents/hooks/rules-first.mjs`).
- `{{questions}}`: the questions that they raise on the architecture (`questions/architecture.json`) and on new excuses (`ASKS_ABOUT_EXCUSES` in `scripts/review/practice-review/briefs.mjs`).

Each branch keeps the last review that was started on it: the ref `refs/practice-review/<branch>` leads to a copy of the checkout as it was read last. That is a commit with a note as its message: the task, the base, the other branches that had work which the base leaves out, when it was read, the earlier review that it goes on from, where there is one, and the copy that the reviewers read once somebody has read the fixes too (`scripts/review/practice-review/reviews.mjs`). One that was started with no branch checked out is the worktree's `PRACTICE_REVIEW_HEAD`, and goes by the name `HEAD`. None of them is pushed, and the one of a branch that is gone is cleared once it is a week old.

A review is found by the name of its branch alone. After a rename, or on a branch made of the reviewed one, git cannot tell for sure where the work came from, and a wrong guess would let fixes through that nobody read. So `--again` and `--record` are refused where no review was started, with the names of the last ones, and `--started-on <branch>` makes one of those this branch's own. The same option brings along a second look that was taken under that other name since. A review with a `--base` that left out work which this branch had by then, as that of another layer of a stack does, is not named there, and is refused. They are refused as well where the name was used before and the review is of other work. It is when less than a quarter of the lines that it read are in this change, or of the lines of this change where those are fewer. A review whose work was all taken out again is still of this work. A review of a few lines goes by its files (`scripts/review/practice-review/same-work.mjs`). And a review stays on the machine it was started on, so whoever goes on with the branch in another checkout, after a merge or a small fix, records with `--skip` where it was reviewed.

`--record` is also refused while something that changed after the copy that was read last waits for a reader (`scripts/review/practice-review/unread.mjs`):

- **Fixes** with enough code (`LEAST_CODE_FOR_A_SECOND_LOOK`) wait for the second look, once for each review. That is the lines they add, or the ones they take out where those are more, in every file that has to be read (`hasToBeRead`). A line that is taken out counts when `main` or the branch below has it, and not when the branch itself had added it. No line counts that the file had before in another layout or in another place, nor one that was taken out and is back as the reviewers or `main` had it.
- **A new excuse** waits for that look however small its fix is, and for another one when it comes after that. A new entry in the list that a check or a spec keeps of what it lets through is one too, where the `paths` of `exception-in-a-check-is-true` name its file. A new file with such a list belongs there. So is each line, but for a comment, that the settings of a linter, the import rules, the practices or these questions gain, lose or have in another place or with another indent.
- **New work** waits for a review of its own. It is `LEAST_CODE_FOR_JOBS` lines of code or more that changed after the second look, or that are more than the review itself read. `--again` refuses it too. The refusal names the command, with the copy that was read last as its `--base`, so its reviewers get only what is new.

A review with a `--base` reads only what came after that. `--record` says so as it records, and names the files with earlier changes. The record does not keep that: say it in its text, and in the pull request. The record of a review that left something out answers on the branch that it was made on and on no other, so a lower layer of a stack is asked again once the upper one is merged into it.

## A line in the map

`held.json` has a line for what no practice and no question says by itself. The comment at the top of `scripts/checks/repo/rules-held.mjs` lists its keys. The map is of the documents that are mostly rules (`DOCUMENTS` there): what the `AGENTS.md` of a small package asks for is held only where a practice or a question names it, and nothing says which of those rules are free.

- `check` names a file, or a file and a name in it. Open it and see that it fails for this rule before you write it down. A hook counts, and holds only an agent whose tool runs hooks.
- `"in part"` or `"no hole known": true`, one of the two, on a heading that a check or a question holds. `"in part"` names the rule under it that is still free. The other says that somebody broke each rule under it, and each breach was seen.
- `text` says why nothing better holds it, or what could.

Which of the two it is shows only when the rules are broken: a heading with one check under it looks held. Write the breach of each rule in three spellings, as an agent would, and in each kind of file that the rule is about. Then take out the line that keeps the rule, in a file that is there. Put them in a folder, each file at the path that it would have here:

```bash
node scripts/practices/try.mjs <folder>   # each practice that refuses it, and each question that it raises
```

A rule is held where a practice refuses each spelling, or where a question is raised whose `ask` leads to it. One that is asked of every file seldom does. One without a pattern comes with every breach in its files, so that it is raised proves nothing: count it only where its `ask` names what this breach does. A practice may refuse another file than the one with the breach, as it does the controller of a handler that raises a new error, and that shows only when the other file is in the folder too. What an import rule, a linter, the types or a spec refuses does not show there, so run that check on the breach. What nothing notices goes into `"in part"`, and so does what you are in doubt about. Have somebody else try before you write that no hole is known: of about twenty headings that said so, nearly all let something through when others broke them once more.

## An excuse

Where a practice says `excusable: true`, a line that is right to break it says why, on that line or the one above: `// allow(<id>): <why>`. The reason says what is different about this line. A reviewer reads each new one.

A hit that no reason can excuse, in a practice where the others can be, is reported with `{ excusable: false }`. `rewritten-migration` does that where the reason above a migration was given for an earlier change of it, and for the first schema, which ran on an empty database. `count-then-insert` does it outside a repository, where the write can always be handed the limit.

## The tests

`pnpm check:practices` runs on every branch: the practices over the whole tree, and the tests that read this repository, such as `samples.test.mjs`. The tests of the tools take minutes, so they run on `main` and on a branch that changes a tool or something else that they may read (`toolTestsNeeded` in `scripts/ci/selection.mjs`). They are `pnpm test:practices` for this folder, the review step and `stale-sentences.mjs`, `pnpm check:tests-prove` for `tests-prove.mjs`, and `pnpm check:hooks` for the hooks.

A test that asks whether something is still in the repository belongs to the first. Give it a quick file of its own and name that file in `check:practices`. Among the others, the branch that breaks it would pass. The same goes for a test that reads a ledger or `held.json`: many branches change those, so neither counts as a tool.

## When a check is wrong

It stops code that is right, lets the wrong code pass, or throws: the run then names it and the file it was on, goes on without it and fails. Fix the check and add the case to its test, in the same change. Never write in a ledger by hand, and never excuse a line to get past a check that is mistaken: it stays mistaken for the next person.

One that finds more than before gets its ledger anew: remove `<id>.ledger.json`, run `--freeze <id>`, and read in the diff that only what it newly finds was added. One that finds less than before fails until `--shrink` has lowered its ledger.

A ledger with a merge conflict in it is the one that you do write in: keep the entries of both sides, the higher number where they differ, then run `--shrink`.
