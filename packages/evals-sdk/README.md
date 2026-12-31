# @oppenheimer/evals-sdk

Evaluates what a model does. You bring the cases, the turn and the checks; it
runs each case several times, says whether it held, and sets one version of a
prompt, a tool or a skill against another.

```ts
import { check, compare, runEval } from '@oppenheimer/evals-sdk';

const result = await runEval({
  cases: [{ id: 'thanks', message: 'thanks!!' }],
  variants: { before: oldPrompt, after: newPrompt },
  runs: 3,
  turn: (item, prompt) => askTheBot(prompt, item.message),
  grade: (turn) => [
    check('is short', turn.answer.length <= 240, `${turn.answer.length} characters`),
  ],
});

compare(result, 'before', 'after').outcome; // improved, not_improved or unclear
```

An eval in this repository is that as a command (`scripts/evals/bot-react/run.ts`
is a whole one):

```ts
import { evalCommand } from '@oppenheimer/evals-sdk/node';

evalCommand({ dir, about: { model }, cases, variants: { bot: null }, turn, grade });
```

It takes `--case <id>` and `--runs <n>`, and refuses any other word once the eval
names its own flags in `flags`. `isCalled` lets `--case` take another name of a case. It prints a line for each case and run,
writes `reports/<when it started>.json`, after each run too, and exits 0 on a pass, 1 on a failure, 2 when it
showed nothing either way.

## What counts

| A check answers | Meaning |
| --- | --- |
| `right`, `wrong` | It read the turn |
| `not_applicable` | What it looks for never came up: not a chance the model had |
| `unsure` | It could not tell. Never counted as right |

One wrong check makes the run wrong. A case passes when more than half of the
runs that applied are right, or every one with `pass: 'all'`. It is `unsure`
when the unsure runs would decide it, and so is a run whose turn or check threw.

`compare` weighs every case the same. It answers `improved` only when the new
version is right more often however the unsure runs are read, and no case that
passed now fails. It counts runs and does no significance test: three runs a
case show a large difference, not a small one.

## Exports

| `.` (logic only: a script, the API) | |
| --- | --- |
| `runEval` | Every case, under every variant, `runs` times |
| `check`, `answerOf`, `tally` | One check, what a turn's checks come to, how many of each answer. `tally` also counts turns that already happened |
| `caseVerdicts`, `verdictOf`, `overallVerdict`, `runsOf` | Whether each case held, and the eval |
| `compare` | One variant against another |
| `Judge`, `labelJudge`, `proveJudge` | A model that reads what code cannot; one that answers with a label; its test on examples whose answers are known |
| `pool` | At most so many at once, results in order |

| `./node` (the command line) | |
| --- | --- |
| `evalCommand`, `exitCodeOf` | An eval as a command |
| `arg`, `flag`, `writeReport` | Its flags and its report |

A `Judge` is a function, so any model can be one: Claude, or a classifier that
answers with a probability and says "cannot tell" below a threshold.

```bash
pnpm --filter @oppenheimer/evals-sdk build
pnpm --filter @oppenheimer/evals-sdk test
```
