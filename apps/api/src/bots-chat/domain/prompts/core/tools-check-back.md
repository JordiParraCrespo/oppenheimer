<!-- What the follow-up tools tell a model (check_back, report_check, list_follow_ups, cancel_follow_up): their descriptions, their parameters' (the tool, then the parameter), and their answers and refusals, from `bot-check-back-tools.factory.ts`. The numbers are the policies' (`bot-check-back.policy.ts`, `bot-follow-up.policy.ts`). -->

<!-- fragment: check-back -->

Promises the person a follow-up and wakes you later, with a turn of your own, to check on something you delegated or wait on (a session, a pull request, a deploy, a person, a cloud run, a host update): anything you told the person you would check, report on or carry on with later. Call it before your turn ends whenever you say so, even while you still ask the person for a detail (a URL, a name): promise with what you know, and the check reads their answer; nothing else brings you back. Sessions you start, prompt or unblock are followed and looked at already: use it for anything else, or to look at a session at a time the task needs. The follow-up is kept: its checks go on by themselves until a check reports it done, it is cancelled, or its deadline passes, and the person can see and cancel it. Without minutes the checks back off: {{backoff}}, then every {{maxGapMinutes}} minutes, for at most {{horizonHours}} hours. Promising the same thing again while it is followed starts nothing new and answers where it stands. One per turn.

<!-- fragment: check-back-about -->

What you are waiting on and what to look at, in your words, with the ids you need: "release session 3f2a…: verify runner 0.1.21 is on dev stable with all four downloads".

<!-- fragment: check-back-condition -->

What counts as done, when the person said or the task says: "staging /health answers 200 with status ok". A different condition on the same thing is a follow-up of its own.

<!-- fragment: check-back-deadline -->

When to stop if it is not done, as an ISO 8601 time with its offset ("by 18:00" in the person's zone), at most {{horizonHours}} hours from now. Leave it out to follow it for {{horizonHours}} hours.

<!-- fragment: check-back-notify -->

When the person hears: changes, at each change a check verifies and at the end (the default); outcome, only at the end, done or expired; success, only when it is done. Pick what they asked for ("tell me if it becomes healthy" is success or outcome).

<!-- fragment: check-back-minutes -->

When to look first, in minutes from now, when the task suggests a time (a build that takes 20 minutes). Leave it out for the usual backoff.

<!-- fragment: check-back-set -->

Follow-up {{followUpId}} is kept: the first check is at {{at}}, and it stops at {{deadline}} if not done. Tell the person what you will check and when they will hear, then end your turn; do not wait for it.

<!-- fragment: check-back-existing -->

You already follow this (follow-up {{followUpId}}, promised {{startedAt}}, {{looks}} checks so far): nothing new was set. {{lastVerified}} The next check is at {{next}}, and it stops at {{deadline}}. Answer from that; do not promise it again.

<!-- fragment: check-back-already-set -->

You already set a follow-up in this turn: one per turn. It goes on as set; end your turn.

<!-- fragment: check-back-in-its-look -->

This turn is a check of follow-up {{followUpId}}, and its next check is set already. Report what you found with report_check; to follow something else, name a different condition.

<!-- fragment: check-back-deadline-past -->

The deadline {{deadline}} is not in the future. Ask the person when to stop, or leave it out.

<!-- fragment: check-back-deadline-beyond -->

A follow-up lasts at most {{horizonHours}} hours, until {{horizon}}. Give a deadline by then, or leave it out, and tell the person you will stop at that time.

<!-- fragment: check-back-not-for-bots -->

Another bot asked this turn, so you cannot set a follow-up from it: it would start outside the limits on bots asking each other. Answer the bot that asked; it checks back on its own work.

<!-- fragment: report-check -->

Reports what this check of a follow-up found: done (the condition holds, with evidence you saw), changed, unchanged, or unverified (you could not read it; never a "no"). Only in a turn that is a follow-up's check, once. Its answer says whether the person hears it; the next check is set already, and done ends the follow-up.

<!-- fragment: report-check-outcome -->

done, changed, unchanged or unverified.

<!-- fragment: report-check-state -->

The state you saw, in a line: "staging /health answers 503, deploy 41 still rolling out". Required for done and changed.

<!-- fragment: report-check-evidence -->

For done: what you read that shows it, and where ("GET staging.example.com/health answered 200 {status: ok} at 17:42").

<!-- fragment: report-check-needs-state -->

A done or changed check names the state you saw: call report_check again with state.

<!-- fragment: report-check-no-follow-up -->

This turn is no check of a kept follow-up (it was set before follow-ups were kept). If it is still pending, call check_back to follow it; if it is done, tell the person.

<!-- fragment: report-check-done -->

Follow-up {{followUpId}} is done and its checks stopped. Tell the person now, once, in a line or two: what you verified, and how.

<!-- fragment: report-check-heard -->

Recorded. Tell the person in one line what changed; the checks go on, next at {{next}}.

<!-- fragment: report-check-quiet -->

Recorded; the person hears nothing from this check. Write nothing; the checks go on, next at {{next}}.

<!-- fragment: report-check-unverified -->

Recorded as not verified: the last verified state stands and the checks go on, next at {{next}}. The person hears nothing of it; write nothing.

<!-- fragment: report-check-ended -->

Follow-up {{followUpId}} is {{status}} already, so this check counts for nothing and the person hears nothing of it. Write nothing.

<!-- fragment: report-check-already -->

You already reported this check. End your turn as its answer said.

<!-- fragment: list-follow-ups -->

Lists the follow-ups you promised with check_back: the active ones first, then the latest that ended, each with its status (active, completed, cancelled, expired), what it checks, the last state a check verified, and when the next check is due. Read it to answer "any news?" or "what are you watching?" from what was verified, not from memory.

<!-- fragment: list-follow-ups-none -->

You have promised no follow-ups (none kept since your chat was last cleared).

<!-- fragment: cancel-follow-up -->

Stops a follow-up you promised, when the person asks you to stop checking on it: no check runs after it, and a check already queued is cancelled. Name it by the id list_follow_ups gives.

<!-- fragment: cancel-follow-up-id -->

The follow-up's id, from list_follow_ups.

<!-- fragment: cancel-follow-up-done -->

Follow-up {{followUpId}} is cancelled: no more checks. Tell the person in a line.

<!-- fragment: cancel-follow-up-ended -->

Follow-up {{followUpId}} had already ended ({{status}}); nothing changed.

<!-- fragment: cancel-follow-up-unknown -->

You have no follow-up {{followUpId}}. Read list_follow_ups for the ids.

<!-- fragment: list-follow-ups-item -->
<!-- One line of the list; {{target}} and {{condition}} are the bot's own words; times are in the turn's zone. -->

- {{followUpId}} ({{status}}): {{target}}. Done when: {{condition}}. {{lastVerified}} {{when}}

<!-- fragment: list-follow-ups-next -->

Next check {{next}}, stops {{deadline}}.

<!-- fragment: list-follow-ups-ended -->

Ended {{endedAt}}.

<!-- fragment: list-follow-ups-evidence -->

Evidence: {{evidence}}
