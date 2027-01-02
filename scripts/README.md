# Scripts

What this repository runs on itself. Every file is in the folder of its job;
none sits beside this one. `package.json` names the commands.

| Folder | What is there |
| --- | --- |
| `checks/api/` | what the API and the backend packages must hold: modules, their graph, prompts, the generated client, public types. The rules of the structure check are in `structure/`, one class each |
| `checks/frontend/` | what the console and the frontend packages must hold: structure, heights, the UI catalog, the compiler, bundle size, one copy of each React singleton. The rules of the structure check are in `structure/`, one class each |
| `checks/repo/` | what every package must hold: the practices' runner, what holds each rule, comments, copied code, dependencies, flags, changesets, product notes |
| `practices/` | the written rules a script can see, one file each in the folder of its area ([README](practices/README.md)) |
| `ci/` | the local pipeline: what a branch selects, and what runs for it |
| `evals/` | the evals of the bots and of the coding agents |
| `review/` | what a finished change goes through: fresh reviewers, lines no spec holds, sentences that went untrue |
| `stack/` | the local stack, and the screenshots taken on it |
| `scaffold/` | what writes the skeleton of new code |
| `lib/` | what scripts and test suites share: `Check`, `RuleCheck`, `Checkout`, the Chromium to launch |
| `dev/`, `deploy/`, `runner/`, `desktop/`, `monitoring/`, `geoip/` | setting up a checkout, the dev deployment, the runner's and the desktop app's releases, logs and metrics, the location database |

## Adding a check

1. Extend `Check` (`lib/check.mjs`): say what it is called, what is wrong and what
   to do about it. It then reads the command line, prints and ends as the
   others that are built on it do. `this.checkout` (`lib/checkout.mjs`) reads the repository. Put it in
   `checks/<area>/<what-it-checks>.mjs`, with its test, and any list
   of known exceptions or budget it reads, beside it. A rule on its own that
   reads one file at a time is a [practice](practices/README.md) instead.
   A check that holds several rules extends `RuleCheck` (`lib/rule-check.mjs`): each
   rule is a class in a file of its own, in a folder named after the check, and
   the check lists them.
   Then break its rule once in `checks/commands.test.mjs`, which proves that what
   it finds fails the run.
2. Give it a `check:<name>` command in the root `package.json`, and a step in
   `ci/plan.mjs`.
3. A change to a check of the lint job forces no full run: that job runs every
   time. One that another job runs needs a row in `CHECKS_OF_OTHER_JOBS`
   (`ci/selection.mjs`), with the package whose steps run it, or with none for a
   full run. Without the row, an edit of it does not start that step.
