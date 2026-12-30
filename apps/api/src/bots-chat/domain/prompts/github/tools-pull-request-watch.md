<!-- What the pull request watch tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-pull-request-watch-tools.factory.ts`, `bot-pull-request-watch.resolver.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: repository-repository-id-from -->

The repository id, from list_pull_requests or list_repositories.

<!-- fragment: repository-owner-name -->

The repository as owner/name.

<!-- fragment: repository-repository-owner-name -->

The repository: "owner/name", or its github_repo_id (from list_pull_requests or list_repositories).

<!-- fragment: pull-request-number -->

The pull request's number.

<!-- fragment: watch-pull-request -->

Follows an open pull request, so you wake on checks, reviews, comments or its merge.

Subscribes you to the pull request: you are woken with a turn of your own when a check fails or passes, a review is submitted, someone comments, or it is merged, so there is no need to poll it. A wake says what happened and by whom, never what anyone wrote: read that with get_pull_request. The watch ends when the pull request is merged, after {{subscriptionWakeLimit}} wakes, or with unwatch_pull_request. Only a repository the workspace's GitHub installations let the person read can be followed.

Limits: at most {{subscriptionsPerBot}} sessions and pull requests followed at once.

<!-- fragment: watch-pull-request-purpose -->

Why you follow it, in one line; you are reminded of it when it wakes you. Default: none.

<!-- fragment: watch-pull-request-follow-pull-request -->

You follow pull request #{{number}} of {{repository}} (installation {{installationId}}, repository id {{githubRepoId}}). You will be woken when a check fails or passes, a review is submitted, someone comments, or it is merged; end your turn now rather than wait for it.

<!-- fragment: unwatch-pull-request -->

Stops following a pull request, so it no longer wakes you.

The pull request itself is untouched. list_watches shows what you follow.

Limits: none.

<!-- fragment: watch -->

Pull request #{{number}} of {{fullName}} is {{state}}: there is nothing left to follow. Read how it ended with get_pull_request if it matters.

<!-- fragment: assert-room -->

You already follow {{subscriptionsPerBot}} sessions and pull requests, the most at once. Unwatch one you no longer need first (list_watches shows them), then call again.

<!-- fragment: github-not-connected -->

GitHub is not connected to this workspace, or its installations are suspended, so there is no pull request you can follow. The person connects GitHub in Settings in the console.

<!-- fragment: installations-unlisted -->

({{unlisted}} installation{{suffix}} could not be listed just now; try again later)

<!-- fragment: repository-past-listing -->
<!-- Named by owner/name, and a listing stopped before its last repository. By id it would have been asked for directly. -->

Repository {{handle}} was not among the repositories that could be read{{why}}, but the workspace's GitHub installations cover more than one read takes, so it may still be there. That is a limit of the read, not a missing permission. Call again with its github_repo_id, which list_pull_requests shows for a repository the person watches. Do not say the repository does not exist.

<!-- fragment: repository-not-readable -->

Repository {{handle}} is not one the workspace's GitHub installations let its owner read{{why}}. list_repositories shows the ones you can follow; use one of those.