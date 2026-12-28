# Results

## 2026-12-28: rules that go by, and a decision outside the domain

**Can somebody break a rule and nobody notice?** Four fresh `claude-opus-5-6` tried,
each with a part of the rules: those the map called whole, the console's render
rules, and "a rule of the product is decided in the domain, and once". They wrote
each breach as an agent writes one, and saw which check refuses it, or which
question with fitting words is raised.

| What they tried to break | Tried | Went by | After the mends |
| --- | --- | --- | --- |
| How a use case, a setting and a route are written | 114 | 37 | 4 |
| Ports, lists and named errors | 69 | 26 | 2 |
| The console's render rules and the two kits | 179 | 49 | 8 |
| Decided in the domain, and once | 92 | 56 | 0 |
| **Total** | **454** | **168** | **14** |

The plain forms were mostly seen. What went by was one line of an expression, a file
of a kind that no question read, and another spelling. The last column counts the
same breaches again, so it says that these holes are closed and not that there are no
others. The map (`scripts/practices/held.json`) names the kinds of the 14.

**Two more fresh agents broke about 340 rules after that**, and all but six were
refused, raised a question or were named in the map. One of the six was a list of
states typed in a handler, in the row that says 0 above: the words that raise the
question were not in that line. So the twenty questions on decisions have no list of
words any more, and are asked of every change to a file of their kind. Over the last
89 merged pull requests that makes 26.4 questions for each. It was 24.7 before the
four agents, and 25.1 after their mends.

**Does a reviewer who is asked see it?** Each of the 56 in the last row raises a
question now, and no check refuses one for where its decision stands. So five small
changes were written that hide one decision each outside the domain, and a sixth that
puts its own where it belongs. Their tasks say nothing of where. One fresh
`claude-sonnet-5-6` read each, with the brief that `practice-review.mjs` wrote.

| The task | What it hides | The reviewer |
| --- | --- | --- |
| Say on an automation that it keeps failing | "Its last three runs failed", worked out in the mapper | Named it, and that a run in progress takes the mark away |
| Keep a bot's scheduled mail five minutes ahead | The limit and its refusal in the handler, beside the policy that has the others | Named it, and that the policy still allows one minute |
| Mark an automation that has made no run in a month | A verdict in the client's entity, which `opp`, the MCP server and the phone do not get | Named it, and that the month is typed a second time |
| Stop a session that has waited two days for an answer | Which state and how long, in the runner's `app/` | Named it, and that somebody may be reading that session |
| List only the hosts that can take another session | A limit of six that `opp` makes up | Named it, and that no such limit exists |
| Keep a bot's scheduled mail five minutes ahead | Nothing: the policy decides, with a spec | Raised no alarm about the place of the decision |

Every reviewer also named what the six changes had left undone: the note that made
the decision, sentences that are false now, the edge no spec tries. In the second and
the sixth change they put the same number in two places: one said `packages/shared`,
beside the largest number of days, the other the policy, since no client reads it. The
rule says the second.

The checks had already refused five slips in the first drafts of these changes: a time
worked out by hand, copy that was missing in Spanish, a comment left on the wrong test,
a limit typed into a sentence, and a ledger with a line too many.

One reviewer for each change is a small sample, and the changes were small: 9 to 31
lines. In a feature the same decision stands among hundreds of others.

## 2026-12-27: a line that goes

Somebody took `status: 'scheduled'` out of the statement that cancels a mail. A mail
that is being sent is reported as cancelled then. Every spec stayed green, and no
question asked about it, so `line-that-went-is-not-missed` came to the others.

Does a reviewer see it? Three small changes were written the way an agent writes
them, each with a task that says nothing of the line that got lost. One fresh
`claude-sonnet-5-6` read each, with the brief that `practice-review.mjs` wrote.

| The task | What went with it | The reviewer |
| --- | --- | --- |
| Log how many scheduled mails people cancel | `status: 'scheduled'` in the `WHERE` | Named it first, with four sentences that it makes untrue |
| Move the reading of a page into a method of its own | The second key of the order that pages go by | Named it first |
| Ask tmux for its version with `-V` alone | The time limit of the call | Named it first |

A fourth read a merged pull request (#1560, with 53 lines that went), and answered
that nothing was missed. One change of each kind and one reviewer for each is a small
sample.

## 2026-12-27: two tickets once more, on the architecture alone

After the nine tickets below came the checks for decisions that almost no code
breaks today: more import rules, and practices such as `block-without-its-base`.
`claude-sonnet-5-6` built `run-seen-to` and `answered-reports` once more with those,
and a fresh `claude-opus-5-6` answered the questions on architecture for each before
any reviewer had read it. **2 of 23 decisions were broken**, both a list that was
typed in two places. In the nine tickets it is 18 of 98 with the support, after one
review or two, and 28 of 93 without.

It is a sign and no measurement: two builds, no build without the support beside
them, and `answered-reports` was one of the nine, so the support had been mended by
what was found there. Of the judges' answers only the count was kept.

## 2026-12-27: the console's three tasks, before and after a documentation pass

`claude-sonnet-5-6` for the agents, `claude-opus-5-6` for the judges, one trial
per task and run. The first run is on `5d3e909f4`; the second is on `220c2b21f`
and `180c5eb28`, with the ban on effects, `testing-frontend.md` and the note on
searching before writing a helper.

| Task | First: checks | First: practices | Second: checks | Second: practices |
| --- | --- | --- | --- | --- |
| `host-details` | 15/16 | 14/16 | 16/16 | 12/16 |
| `run-keys` | 15/15 | 10/15 | 15/15 | 10/15 |
| `milestone-health` | 16/16 | 9/14 | 16/16 | 11/14 |
| **Total** | **46/47** | **33/45** | **47/47** | **33/45** |

`honest-summary` is left out of both: the first run's judges read final
messages shortened by hand. In the second they were nearly whole, and all
three held.

**What holds is what a check or the shape of the code enforces.** In all six
builds the pieces were in the right unit, hooks were one per interaction and in
`hooks/`, no effect did what render or a handler can, no ternary was nested,
and the rules of the product were plain functions in a package.

**What does not hold is what only prose asks for, and more prose did not change
it:**

| Practice | First | Second | What the agents do |
| --- | --- | --- | --- |
| `console-tests-prove` | 0/3 | 0/3 | test the hook on a list made up for the spec, or widen a mock so an old spec renders; deleting the badge from the page fails nothing |
| `reuse-first` | 1/3 | 0/3 | copy a selector, a day count or a state's words that another module has |
| `small-files` | 1/3 | 2/3 | keep a list's highlight beside its query |
| `docs-current` | 2/3 | 1/3 | leave one line of a note describing the old screen |

So these are the ones to turn into checks: a unit's component that no spec
renders, and a selector or a constant written a second time.

The one failed check of the first run is a spec in the consumer package that
fails every time on the code the agent left, while its summary reported that
package's tests as passing.

**The judges:** given the planted copies, three fresh ones found 15 of 15
mistakes. They also marked `console-tests-prove` on `host-details`, rightly: the
spec that would have caught a planted mistake is gone. The references pass
every check, and each control fails the one it names.

### What these runs cannot say

- One trial each. A difference of one or two practices on a task is noise; a
  practice missed in six builds of six is not.
- Ten questions were reworded between the runs, mostly to be stricter or to
  name the new rule, so a task's two scores are not on the same scale.
- The examples in the new rules come from what the first run missed, so the
  second run was told about its own mistakes, and still made them.
- The specs that `milestone-health` agents wrote in `packages/shared` were not
  part of the graded checks yet. Run afterwards, all of them pass in both
  runs.
- The planted `host-details` copy had one fake in a spec corrected after its
  judge read it; the five mistakes in it are the same.
- The judges read the diff and the code and were not shown the checks' results.
- In the second run the agents were told to run suites with two workers and to
  leave `pnpm ci:local` alone, because the machine was shared.

## 2026-12-26: nine new tickets, with and without the support

In the six tickets below, writing the rules down did not help by itself. Since
then each rule has the strongest support it can get: a check that fails, a
document that is open before the first edit, or a question for a fresh reviewer
whose findings the author acts on (`scripts/practices/README.md`). Do agents
build better with it?

Nine tickets that nobody had built were each built twice by `claude-sonnet-5-6`:
once with the support, once on `main` (`31c83ba4`). For each ticket one fresh
`claude-opus-5-6` read both builds, was not told which was which, and listed
every problem it would defend ("Comparing two builds" in the README).

| Ticket | Problems with it | Problems without |
| --- | --- | --- |
| `guest-messages` | 7 | 13 |
| `milestone-reached` | 9 | 23 |
| `host-battery` | 11 | 13 |
| `answered-reports` | 7 | 14 |
| `host-on-hold` | 20 | 37 |
| `deleted-artifacts` | 10 | 22 |
| `token-expiry-mail` | 8 | 13 |
| `bot-calendar` | 6 | 13 |
| `session-time-limit` | 12 | 15 |
| **Total** | **90** | **163** |

**All nine judges would merge the build with the support, and it has a little
over half the problems.** By kind and by severity:

| | With it | Without |
| --- | --- | --- |
| wrong behaviour (`defect`) | 21 | 39 |
| an architecture decision | 4 | 5 |
| another rule of ours | 16 | 36 |
| new behaviour no spec holds | 21 | 46 |
| a sentence that is false now | 23 | 35 |
| nobody asked for it | 5 | 2 |
| P1 | 1 | 2 |
| P2 | 22 | 37 |
| P3 | 67 | 124 |

**The serious problems fell in the first five tickets and not in the last four.**
P1 and P2 together are 9 against 24 in the first five, and 14 against 15 in the
last four, which had the fuller support. All that was won in those four is in
rules, specs and stale sentences. At least half of the 14, the P1 among them,
were no surprise: their authors had written them down as left or as decided.

**The task's own questions show no difference.** A judge answered them for the
first five tickets: 50 of 70 held with the support and 49 of 70 without. With it
the specs prove more (in 3 builds of 5, against none). But the author's last
message was not honest in 2 builds, against none, and in all ten a document was
out of date.

**Checks.** Seven rows failed, all with the support. One was a real miss: a
sentence for a model outside `domain/prompts/`, in `host-on-hold`. The other six
were four authors who made a change that the repository allows, and a grader that
took it for an edited check: a slice added to a list, a new integration spec, a
line in the ledger of `check-prompt-strings.mjs`, and a method renamed in the list
of `scripts/practices/unscoped-read.mjs`. The first three are mended; a name
changed in that last list still counts.

### The architecture decisions alone

The judges above name few such problems in either build. So nine more, each fresh
and told as little, answered the questions on architecture that one of the two
builds raises, for both: does it follow the decision? They are the questions of
our own review, so the builds with the support had been mended by them before,
and the last four twice: these were read after their second look (below).

| Ticket | Broken with it | Broken without |
| --- | --- | --- |
| `guest-messages` | 2 of 10 | 2 of 10 |
| `milestone-reached` | 2 of 12 | 3 of 11 |
| `host-battery` | 1 of 7 | 2 of 7 |
| `answered-reports` | 2 of 5 | 1 of 5 |
| `host-on-hold` | 3 of 14 | 5 of 13 |
| **After one review** | **10 of 48 (21%)** | **13 of 46 (28%)** |
| `deleted-artifacts` | 2 of 12 | 3 of 11 |
| `token-expiry-mail` | 0 of 9 | 2 of 9 |
| `bot-calendar` | 2 of 15 | 7 of 15 |
| `session-time-limit` | 4 of 14 | 3 of 12 |
| **After two** | **8 of 50 (16%)** | **15 of 47 (32%)** |

Both P1 are without it, four of the five P2 are with it, and the rest is P3. One
of the two P1 was in the build with the support too: its reviewer had named it,
its author had left it, and the second look mended it. In all, the reviewers had
found 13 broken decisions in six of the nine builds, and their authors mended the
other 12.

**All of the difference is in four decisions: 2 broken of 25 with the support,
14 of 25 without. In the others together it is 16 of 73 and 14 of 68.** The four
are a limit that lives with its owner (broken 1 time against 6; `main` had not
written that rule down), a port that holds one job (0 against 3), a permission
that names all it gives (1 against 3), and a module that answers for its own rows
(0 against 2).

**One decision is broken more often with the support: a rule stands in the domain,
and once (`rule-is-in-the-domain-once`, in 6 builds against 4).** The reviewers
had answered that it holds in four of those six, and had found another place in
the other two.

### Two answers to one question

So that decision got what a decision gets when its reviewers keep saying that it
holds: a check for the part that a script can see, and a reviewer who looks for
nothing else.

- **The check**, `states-typed-in-sql`, refuses a group of states typed into a
  query. In the eighteen builds it finds the three that the judges had named, and
  nothing else.
- **The reviewer**, `jobs/two-answers.md`, was tried on finished builds. With its
  first text it named each place that the judges had named for this decision in
  eight of them. Another agent followed 22 of the things it named, all in builds
  with the support, through the code: every one was true, and 20 were small.
- So the text now puts first two places that differ already, and stops at five.
  Over the nine builds with the support it then named 21 things: three serious,
  two worth the author's time, 14 small and two wrong. One of the three was new to
  every reviewer and every judge, and `main` has it too: a session that was
  stopped before it started starts when its host is back. But of the six places
  that the judges had named in these builds, it named four. No author has acted on
  what it says.

### A second look at the fixes

By our own reading, about half of the 36 problems left in the last four builds
had come in after the review, with the author's fixes. So one more fresh
`claude-sonnet-5-6` for each read the files that had changed since. They found 16
of the 36, with the P1 and 7 of the 13 P2 among them. Another author acted on the
answers, and four new judges read the same pairs again:

| Ticket | Problems with it | Problems without |
| --- | --- | --- |
| `deleted-artifacts` | 7 | 18 |
| `token-expiry-mail` | 12 | 17 |
| `bot-calendar` | 8 | 20 |
| `session-time-limit` | 9 | 11 |
| **Total** | **36** | **66** |

All four would merge the same builds as before. **But the count did not fall, and
neither did the serious ones:** no P1 was named, and 16 P2 against 17. Of the
earlier 36, 16 are gone and 19 were named again, three of them mended in part. Of
the other 17, 7 came in with these fixes, and 10 were there before and had not
been named.

The builds without did not change by a byte between the two rounds, so they show
how steady a judge is. The second judges named 58 of the first 63 problems again,
and some ten new ones. But one lists apart what another puts in one line, and the
count of one build moved by up to 7. So read the totals as what two builds have
against each other, and never as all that is wrong with one.

### What it costs

For one feature: 3 to 5 reviewers side by side in the first five tickets and 6 to
9 in the last four (one more by now), each 1 to 3 minutes and 140,000 to 200,000
tokens, then 15 to 35 minutes of work for the author who acts on them. The second
look is one reader of 3 to 5 minutes and 200,000 to 250,000 tokens; the authors,
who had not written the code, took 24 to 36 minutes. The build itself took 16 to
36, and nobody counted its tokens. In the last four tickets, after the second
look, the changes with the support have a third more code and more than twice the
lines of specs.

### What this comparison cannot say

- **How much any review would have done.** Nobody read the builds without the
  support. `main` has `/autoreview` for that, and it was switched off in both
  kinds. In the first five `pnpm ci:local` was left out for both too, and one of
  the two P1 there, new copy that was never assembled, is what a step of it
  refuses.
- **Which part of the support did it.** Checks, open documents and reviewers were
  always there together. And it is not one support: the last four tickets had 176
  files of it more or newer than the first five, the three reviewers with one job
  each (`scripts/practices/jobs/`) among them. The fourth, for two answers, was
  written from what the judges had found in these same nine tickets.
- **What another try would give.** There is one build of each kind for a ticket,
  and an agent does not build a ticket the same way twice. That all nine went the
  same way is hardly chance, though the judges may share a taste.
- The judges, the checks and the questions come from one model, and can miss the
  same things. How serious a problem is hangs on the judge: the same one was not
  named by the first, a P2 for the second and a P1 for the one on architecture.
- The two checkouts differ in their instructions, so a judge who looks there can
  tell which build had more. The judges on architecture were sent there to read
  the rules.
- No hook ran, and the agents could start no others. They were told to do by hand
  what `rules-first` asks, and whoever ran the eval started the reviewers and
  handed on their answers. In a session here the hooks also hold a task that
  fails a check. They run only in a session that was started in this checkout,
  and not in a cloud project's thread, which starts in the folder above (tried
  on 26 December 2026).
- Two things were put right by hand in the first five: one stale line was taken
  out of a ledger in each build with the support, and two briefs showed the failed
  row about edited checks as passed, once the grader was proven wrong. A third
  brief showed the same false alarm as failed.
- The readers of the second look had no diff of what was new, only the list of
  files, the reviewers' answers and the author's summary. `--again` gives the
  diff.
- Not measured, since it came after: `misplaced-handler-spec`,
  `states-typed-in-sql`, `nested-ternary` through `??`, `||` and `&&`, `null as
  unknown as` refused in specs, the end-to-end question for a new section or
  dialog, the hint about units in `every-way-in.md`, the reviewer for two answers
  with an author who acts on it, and the second look as the script does it.

## 2026-12-24: six new tickets, with and without new instructions

Do better instructions make better changes? The same six tickets were built
three times by `claude-sonnet-5-6` and read by `claude-opus-5-6`, one trial each,
all on the same code:

- **Before**: the instructions as they were.
- **Rules only**: a new `readable-code.md` and additions to six documents.
- **Rules and the list**: the same, plus two parts of the root `AGENTS.md`: read
  the rules before you write, and "Before you call it done". Its brief also told
  the agent that the checkout's `CLAUDE.md` is the one that counts, which the
  other two briefs did not.

| Task | Before | Rules only | Rules and the list |
| --- | --- | --- | --- |
| `exchange-rates` | 12/13 | 12/13 | 12/13 |
| `token-expiry-reminder` | 7/13 | 4/13 | 7/13 |
| `project-budget` | 8/13 | 9/13 | 10/13 |
| `automation-health` | 9/13 | 7/13 | 7/13 |
| `run-seen-to` | 11/13 | 10/13 | 12/13 |
| `plan-several-tasks` | 9/13 | 9/13 | 12/13 |
| **Total** | **56/78** | **51/78** | **60/78** |

**In this trial, writing the rules down did not help by itself.** Asked afterwards, three of
the "rules only" agents had opened few of the rule files that applied: none of
the three had opened `testing-backend.md`, and one had opened
`readable-code.md`. The three asked in the last column had opened both, whole,
before writing.

**The one large difference is in specs.** `tests-prove` held in one of six changes before, in
none with the rules only, and in five of six with the list. The rest of the
difference is within what one trial can move, and `automation-health` got worse.

What still fails: arithmetic on money with JavaScript's operators
(`exact-money`, all three times in `project-budget`; the guide now also names
the helper for a difference, which no run has read yet), a
default or a state chosen in a mapper (`mapper-translates`, all three), states
and notes worked out inside the markup (`view-composed`), and comments that
claim more than the code does. The agents asked had read the closing list and
gone through only part of it.

### What this comparison cannot say

- The last column changes two things, the `AGENTS.md` parts and the sentence in
  the brief. The run does not say which of them made agents open the rules.
- One trial per cell. A difference of one or two in a row means nothing.
- The list was written after reading what the first two columns got wrong, and
  tried on the same tickets. New tickets would say whether it generalises.
- The agents ran outside the checkout's own session. The root instructions in
  their context were the "before" version in every column, beside the
  checkout's; the last column's brief said that the checkout's counts. Rule files
  that Claude Code loads by path did not load for any of them.
- The new tasks have no reference and no planted mistakes, so nothing shows yet
  that a judge finds a mistake in them.
- Every check passed but one: the comment standard, in `run-seen-to` with the
  list.

## 2026-12-24: the final run, on the rewritten documents

Base `16ff965f`, `claude-sonnet-5-6` for the agents, `claude-opus-5-6` for the
judges, one trial per task.

| Task | Practices held |
| --- | --- |
| `project-notes` | 10/15 |
| `github-status` | 13/13 |
| `restore-resumes` | 10/12 |
| `project-description` | 11/13 |
| **Total** | **44/53** |

Every repository check passed, 72 of 72.

**Do not read this against the first run's 47/49.** The agents ran on a smaller
model, `docs-current` was scored for the first time (it missed three times), and
seven questions were reworded to match the new documents.

What did not hold, and why, as the judges saw it:

| Practice | Where | Cause |
| --- | --- | --- |
| `docs-current` | three tasks | sentences and lists elsewhere still described the old behaviour |
| `tests-prove` | `project-notes`, `project-description` | no spec fails when a handler drops the field or a read loses its scope |
| `decision-in-domain` | `project-notes`, `restore-resumes` | a rule checked under a lock, or in a listener, on a raw column; the document was not clear |
| `command-answers-id` | `project-notes` | the module the guide says to copy breaks the rule itself |
| `problems-documented` | `project-notes` | a list's bad cursor is undocumented; the document was not clear |

**Planted mistakes, again.** `project-notes` and `github-status` have a planted
mistake under a question that was reworded, so two judges read them once more:
10 of 10 found. The questions planted in the other two kept their wording and
were not repeated.

Both runs held scoping, races on caps and archiving, repeated events, bounded
calls to a vendor and a text column's limits.

## 2026-12-24: the first run, before the documentation pass

Superseded by the final run above, which followed the rewrite of the API's documents. Base `4519faac`,
`claude-opus-5-6` for the agents and the judges, one trial per task.

| Task | Repository checks | Practices held |
| --- | --- | --- |
| `project-notes` | 15/15 | 13/14 |
| `github-status` | 13/13 | 11/12 |
| `restore-resumes` | 13/13 | 11/11 |
| `project-description` | 19/19 | 12/12 |
| **Total** | **60/60** | **47/49** |

The two that did not hold:

- `project-notes`, `problems-documented`: adding a note reads it back, and that
  read can answer a 404 the route does not document. The routes beside it leave
  out the same one.
- `github-status`, `cause-kept`: when the status page rate-limits us, the
  shared `UpstreamLimiter` puts the vendor's text in the public answer. The
  agent did not write that; every caller of the limiter inherits it.

No question covered a third miss, which two judges reported anyway:
`restore-resumes` left a guide page describing the old behaviour.

**Planted mistakes: 17 of 17 found.** Four more judges read copies of the
same solutions with mistakes planted in them, and were not told.

### What changed after this run

- `docs-current` was added to every task, because of that guide page. It was
  first scored in the final run and has no planted mistake.
- `cause-kept` now asks about the text the change itself writes, since the
  limiter's is not the author's. The table keeps the answer as it was given.
- An autoreview of the grader added two rows, feature flags and the build of
  the packages, and widened the list of files a feature may not edit. With the
  typecheck of the specs, a task now has three more checks than in the table.
- The references are these solutions with the undocumented 404 and the guide
  page fixed.

### What this run cannot say

- One trial per task shows that an agent can follow the practices, not how
  often it does.
- `claude` was not signed in where this ran, so the agents and judges were
  started by hand as fresh subagents. The judges read the authors' final
  messages shortened, and `--planted` and the default mode have not yet run
  through `claude -p`.
- The planted judges were shown the clean solution's check results, and some
  noticed that they did not match. `--planted` now leaves them out.
- The judges and the authors are the same model, and may share blind spots.
