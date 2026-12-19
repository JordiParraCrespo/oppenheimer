<!-- What the pull request tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-pull-request-tools.factory.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: address-installation-id -->

The installation id, from list_pull_requests.

<!-- fragment: address-github-repo-id -->

The repository id, from list_pull_requests or list_repositories.

<!-- fragment: address-number -->

The pull request's number.

<!-- fragment: line-comment-path -->

The file, as get_pull_request lists it.

<!-- fragment: line-comment-line -->

The line in the diff.

<!-- fragment: line-comment-side -->

RIGHT for the new file, LEFT for the old one. Default RIGHT.

<!-- fragment: line-comment-body -->

The comment, in Markdown.

<!-- fragment: ci-finding-check -->

The failing check, exactly as get_pull_request names it.

<!-- fragment: ci-finding-root-cause -->

Why it failed, in a sentence or two: the error, where, and what made it.

<!-- fragment: ci-finding-relation -->

"this_change": the pull request caused it. "unrelated": it fails without it (the base, the runner, another change). "unclear": you could not tell.

<!-- fragment: ci-finding-flake -->

"flake": it passes on a re-run of the same commit. "real": it fails the same way each time. "unsure": not re-run, or not known.

<!-- fragment: ci-finding-action -->

"fix_here": change this pull request. "rerun": run it again. "fix_elsewhere": the fix belongs in another change. "ask": the person must decide.

<!-- fragment: ci-finding-next -->

The action in words: what exactly to change, re-run or ask.

<!-- fragment: ci-finding-confidence -->

How sure you are of this finding: high, medium or low.

<!-- fragment: ci-finding-evidence -->

What it rests on, one item each: a line of the log, a file and line, a run you compared.

<!-- fragment: record-ci-findings -->

Records your verdict on each failing check of a pull request, with its evidence.

Records what the failing checks on a pull request came to, one finding per check you looked into: why it failed, whether this change caused it, whether it is a flake, what to do, how sure you are, and the evidence. The person sees the findings with the checks on the pull request's head, so they read a verdict rather than a chat; a push leaves them on the commit before, and a second record of a check on the same commit replaces the first. Read the failing checks with get_pull_request first, and read a check's log before you judge it. It writes nothing to GitHub: to say something there, use comment_on_pull_request.

Limits: at most {{ciFindingsPerRecordMax}} checks per call.

<!-- fragment: record-ci-findings-findings -->

One finding per failing check you looked into, at most {{max}}.

<!-- fragment: record-ci-findings-done -->

Recorded {{findingsCount}} finding{{suffix}} on #{{number}} at {{headSha}}: {{checks}}. The person sees them with the pull request's checks; a push leaves them on the commit before.

<!-- fragment: comment-on-pull-request -->

Posts a comment on a pull request's conversation, or on one line of its diff.

Posts the comment in the person's name, with their own GitHub account: on the conversation, or on one line of the diff when path and line are given. To approve or ask for changes, use review_pull_request instead. It asks the person first unless their permissions let it run.

<!-- fragment: comment-on-pull-request-body -->

The comment, in Markdown.

<!-- fragment: comment-on-pull-request-path -->

Only for a line comment: the file, as get_pull_request lists it. Default: none, a comment on the conversation.

<!-- fragment: comment-on-pull-request-line -->

Only with path: the line in the diff.

<!-- fragment: comment-on-pull-request-side -->

Only with path: RIGHT for the new file, LEFT for the old one. Default RIGHT.

<!-- fragment: comment-on-pull-request-message -->

A line comment needs both path and line. Give both, or leave both out to comment on the conversation.

<!-- fragment: comment-on-line-done -->

Commented on {{path}}:{{line}} of pull request #{{number}}.

<!-- fragment: comment-done -->

Commented on pull request #{{number}}: {{htmlUrl}}

<!-- fragment: review-pull-request -->

Submits a review in the person's name: approve, request changes, or comment.

Submits the review with the person's own GitHub account, with an optional summary and line comments. Approving does not merge: to merge, use merge_pull_request. Requesting changes or commenting needs a summary or a line comment. It asks the person first unless their permissions let it run.

Limits: up to 50 line comments per review.

<!-- fragment: review-pull-request-verdict -->

approve, request_changes, or comment (a review that neither approves nor asks for changes).

<!-- fragment: review-pull-request-body -->

The summary, in Markdown. Optional when you approve.

<!-- fragment: review-pull-request-comments -->

Line comments, each with path, line, side and body, up to 50. Default: none.

<!-- fragment: review-pull-request-message -->

Requesting changes or commenting needs a summary or a line comment. Add body or comments, then call again.

<!-- fragment: review-submitted -->

Submitted the review ({{verdict}}) on pull request #{{number}}.

<!-- fragment: merge-pull-request -->

Merges an open pull request in the person's name, if GitHub's rules allow it.

Merges with the person's own GitHub account, squash by default. Every merge is its own decision: under Ask for approval it waits for the person's yes, under Auto it runs only when the reviewer finds the person asked for it and otherwise waits for their yes, and under Full access it runs unless the person set this tool to Ask; no yes stands for a later merge. The merge is pinned to one head commit: head_sha when you give it, else the head when the call is made, which is the head a card shows, so a yes merges what the card showed and nothing pushed after it. GitHub's branch rules decide too: when they hold it (checks, a required review, a conflict), the answer says so and nothing is forced. Only an answer that says it merged is a merge; get_pull_request confirms the state.

<!-- fragment: merge-pull-request-method -->

squash, merge or rebase. Default squash, unless the repository or the person wants another.

<!-- fragment: merge-pull-request-head-sha -->

The full head commit get_pull_request showed; the merge is refused if the head has moved since. Default: the head when you call.

<!-- fragment: merge-nothing-to-merge -->

Pull request #{{number}} is {{state}}, so there is nothing to merge. Tell the person; get_pull_request shows how it ended.

<!-- fragment: merge-new-commits -->

New commits were pushed to #{{number}} since you read it (its head is now {{headSha}}), so nothing merged. Read it again with get_pull_request, then merge that head if it still should be.

<!-- fragment: start-review-session -->

Starts a review session for one pull request on a host, and returns at once.

Starts a session on a worktree of the pull request's head branch, with Claude Code reviewing it, and returns at once with the session's id. When the host is offline the session is queued and starts when the host is back. You are woken when the review needs input, ends or fails, unless watch is false, so end your turn rather than check on it. The host defaults to your home host, not a project's: a pull request names no project. A pull request from a fork cannot be reviewed this way. It asks the person first unless their permissions let it run.

<!-- fragment: start-review-session-host-id -->

The host to run on (from list_hosts). Default: your home host.

<!-- fragment: start-review-session-watch -->

Be woken when the review needs input, ends or fails. Default true.

<!-- fragment: start-review-session-normalize -->

You have no home host, so the review has nowhere to run. Ask the person which host to use (list_hosts lists them), then call again with its host_id.

<!-- fragment: review-session-host-offline -->

The host is offline: the session is queued and starts when it comes back.

<!-- fragment: review-session-not-watched -->

You are not watching it; read it later with get_session.

<!-- fragment: start-review-session-content -->

Started review session {{sessionId}} for pull request #{{number}} on host {{hostId}}.{{offline}} {{watched}}
