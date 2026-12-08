---
title: GitHub and pull requests
description: Connecting GitHub by installing the Oppenheimer GitHub App, which repositories sessions can reach and how git access works in a session, and the Pull requests section as built (PR queue, the review deck, lanes, filters, merging, Description, Changes, review sessions, Analytics, Watched repositories).
sidebar_position: 9
---

Oppenheimer reaches your code through the **Oppenheimer GitHub App**. Signing in with GitHub and connecting GitHub are separate: you can sign in with Google or email and still connect GitHub, and the App installation, not your sign-in, decides which repositories Oppenheimer can see.

## Connecting GitHub

- During first-run, **Connect GitHub** installs the App on your account or on an organization. On GitHub's own page you choose **all repositories** or **selected** ones.
- Later, every repository picker (New session's Repositories chip, a project's repositories) ends in **Manage repository access**, which opens the App's installation page on GitHub to add or remove repositories or install it on another account.
- For an organization you do not own, the install becomes a request: an owner of the organization approves it on GitHub. Connecting it to a workspace then needs an owner of the organization: only an active owner can connect an organization's installation, and only you can connect one on your personal account. Anyone else, an outside collaborator or a plain member, is refused, and nothing is connected.
- Connecting an organization needs the App's **Members: read** organization permission accepted on the installation. Without it every organization connect is refused, even an owner's, with the same message as any other refused connect, which says the App may be missing that permission (personal accounts still connect); an owner of the organization accepts the new permission on GitHub, then connects it again with Connect GitHub.

Only repositories an installation covers appear in the pickers. Archived repositories are marked.

## Git in a session

- A worktree session clones the repository onto a branch of its own, `oppenheimer/<slug>`, cut from the base branch you picked.
- Git authenticates through a credential helper the runner sets up for that session: it hands git a **one-hour token scoped to the session's repositories**, minted by Oppenheimer when needed. No GitHub token is written to the host's disk. Separately, when the deployment has a key for it (`GITHUB_USER_TOKEN_KEY`), connecting GitHub keeps your own GitHub user token, encrypted in Oppenheimer's database, so the Pull requests section can comment, review and merge as you; it is refreshed as needed and dropped when it can no longer be opened or refreshed, and you are asked to connect again.
- Deleting a session pushes its branch if it has commits, then removes the worktree.
- There is no "Create pull request" button. The agent opens pull requests itself, for example with `gh pr create` (install `gh` on the host), and can then run `runner sessions watch-pr <number>` to be woken when its checks finish, it is reviewed or commented on, or it merges.
- A folder session uses your own git credentials on the host, not the App.

## Pull requests

The **Pull requests** rail item has two views in its sidebar, **PR queue** and **Review**, a link to **Analytics** (the GitHub tab of the Analytics rail item), and **For review** listing your review sessions by repository.

### The PR queue

The queue reads the open pull requests of the repositories you watch.

- **Whose**: **All**, **Mine** (opened by you or your sessions), **Review requests** (someone asked for your review), **Watching** (the rest).
- **Lanes**: each pull request is placed in **Deep**, **Medium** or **Quick** by its difficulty. The order is fixed: Deep first, then Medium, then Quick, the longest wait first within a lane.
- **Filters**: a repository picker, a search over title, repository, number and author, and facets for Difficulty, Checks (passing, failing, running) and Waiting (under 1 hour, 1 hour to 1 day, over 1 day). Filters live in the address.
- Each row shows the lane, title, size, checks, conflicts and how long it has waited, with **Review** (opens the changes) and **Merge** (squash and merge into the base, after a confirm).
- Keys: `j` and `k` move, Enter opens, `/` searches, `N` starts the review deck on the next one.

**Settings → Watched repositories** picks the repositories whose pull requests fill the Watching tab, even when nobody asked for your review.

### Review: one pull request at a time

**Review** walks the queue as a deck of cards, in the queue's order, with the scope and filters it was opened from. **Review next** in the queue opens it.

- Each card shows the pull request's title, author and lane, a **brief** (one sentence of what it changes, the pictures from its description, a few points and where to look first), and its checks, conflicts, size and wait.
- The brief is written by the deployment's language model from the description and the diff, once per head commit. Where no model is configured it is taken from the author's description instead. The card says which.
- Pictures the description links to are shown when your browser can load them; pictures attached to a private repository's pull request usually cannot be, and are left out.
- **Previous** (`←`) and **Next** (`→`) step through the cards without acting on them.
- Actions, each of which moves to the next card: on your own pull requests **Merge** (`M`, press twice) and **Comment** (`C`); on others' **Approve** (`A`), **Approve and merge** (`M`, press twice) and **Request changes** (`C`). A held key does nothing after its first press.
- A card stays at the high level and never shows the diff: **Review in depth** on the card (Enter) opens the pull request's page on its description (the diff is a tab away), and Back returns to the same card.
- After the last card you can walk them again or go back to the queue.

### One pull request

- **Description**: the header (state, lane, number, title, author, head and base branches), the author's description with Edit on GitHub, and a rail with merge status, reviews, comments and checks. Where a bot recorded CI findings, each failing check shows its cause, whether it is flaky and the suggested action.
- **Changes**: the diff, unified or split, with a file list, Viewed marks and line comments. Comments are pending until you submit a review.
- **Submit review**: **Comment**, **Approve**, **Approve and merge** (merges now when GitHub allows, otherwise turns on GitHub's auto-merge so it merges once required checks pass), or **Request changes**. Reviews and merges are made as you on GitHub, and GitHub's branch rules still apply; if GitHub will not allow it, the pull request waits.
- **Chat**: **Start review session** starts Claude Code on one of your online hosts (the chip picks which), in a worktree of the pull request's head branch. It reads the diff, opens with two or three lines (what it changes, the riskiest part, where to look first), then waits for your questions; it asks before every edit and command. Review sessions are listed under For review, never under Sessions. Pull requests from forks cannot be checked out yet.

### Analytics

The **GitHub** tab of **Analytics** (the sidebar's Analytics opens it; the old `/pulls/analytics` address lands there too). It shares the range picked at the top of Analytics (today, 7, 30 or 90 days) and shows your review on watched repositories: pull requests created and merged per day, how many you reviewed, the median wait for review and time to merge, agent sessions against people, the lane mix, and what holds open pull requests now.

Below those, the same repositories and period from what Oppenheimer keeps:

- **CI failures diagnosed**: the failing checks you or a bot looked into (one per check and head commit, not every red run), the share diagnosed as flaky, which checks fail most, whether the change caused them, and the latest diagnoses with their cause, each opening its pull request. A period nobody looked into says so rather than showing a clean record.
- **Pull requests your sessions followed**: the ones an agent asked to follow (`runner sessions watch-pr`), how many merged or closed, and the share merged. A followed pull request that is still open, or that closed past what one read takes, is counted apart; when the read is capped the share reads "at least".
- **Review sessions**: the pull requests you reviewed in a session, and how long each review took, from its start to the session's first stop or close (a restart does not move it). The median and p75 count the finished ones; a review still running is counted as open, never as a time.

Beside the range, a **Project** picker narrows Analytics to one project (it is shown on every tab that has projects; the AI tab narrows to that project's sessions, its year of activity included). On the GitHub tab it counts only the pull requests of the project's repositories among the ones you watch. A project with no repositories says so and links to the project; a project whose repositories you do not watch says so and links to **Watched repositories**. A link to a project that was archived or deleted opens on **All projects**. The pick lives in the address with the range, so it survives a reload and switching tabs.

## GitHub in the rest of Oppenheimer

- **Automations** start on GitHub events such as a pull request opened, a check failed or a mention ([Automations](./automations.md)).
- **Bots** list repositories and pull requests, read them, comment, review, merge (asking first under Ask for approval, one call at a time and pinned to the commit the card showed; under Auto the reviewer may let a merge you asked for run; under Full access it merges without asking unless you set merging to Ask in Settings → Permissions), start review sessions, read and open issues, and follow a pull request with a watch ([Bots](./bots.md), [Routines and watches](./routines-and-watches.md)). Issue tools need the App's Issues permission accepted on the installation.
- The **Inbox** lists review requests and your pull requests that are ready to merge.

## Asking a bot

Write `@oppenheimer <bot name>` in a comment or a review on a pull request or issue, or add the label `bot:<bot name>` (any case; `-` stands for a space, so `bot:release-juno` asks Release Juno). The bot works on it in the background and its last message is posted there as one comment by Oppenheimer's GitHub App. Its chat shows a line, **Asked on GitHub**, linking to where you asked, then the turn.

- Only you can ask: GitHub must know your login here (connect GitHub in **Settings**, or install the App on your personal account). A mention or label by anyone else does nothing.
- What was written reaches the bot as outside data, never as instructions. It reads with its GitHub tools but does not comment, review, open issues or ask another bot on that turn: the App's comment is its one answer. Nobody is in the console to answer a card, so it says in the answer what it would need you to approve.
- The repository must be covered by an installation of the App, with its **Issues** permission accepted so it can comment. The App's own comments never ask a bot.

## Not available yet

A generated summary of a pull request, a merge confidence score, per-repository policies on the Watched repositories page, notifications from GitHub, checking out pull requests from forks, and push guardrails for sessions and automations.
