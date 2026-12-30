---
title: Several accounts
description: Keeping work apart in several Oppenheimer accounts signed in on one browser, Gmail-style, adding another account from the account menu, switching a tab between accounts, Log out and Sign out of all accounts, what stays separate between accounts, one machine as a host in several accounts with each account's own agent logins, and the CLI, MCP server, Chrome extension and phone app with several accounts.
sidebar_position: 1.5
---

You can be signed in to several Oppenheimer accounts in one browser and switch between them from the account menu, as you would between mail accounts. Use it to keep personal projects apart from each company you work for: each is its own account, with its own sign-in and its own workspace.

## Nothing crosses between accounts

Each account has its own projects, sessions, Plan, bots, automations, Inbox, analytics, GitHub connection, model and provider keys, mail, calendar and messaging channels, settings and hosts. Every request the console makes names the tab's account, and an API token you create belongs to the account that made it.

## Adding another account

1. Open the account menu: select your name at the foot of the sidebar (on a narrow screen, your avatar in the menu drawer). With one account signed in, **Add another account** is in the menu. With several, select your account's row at the top of the menu to open the list of accounts on this browser; **Add another account** is under the list.
2. Choose **Add another account**. The sign-in page opens.
3. Sign in to the other account, with e-mail and password, or with GitHub or Google where the deployment offers them. To make a new account, choose to sign up instead; it goes through first-run like any new account.

Back in the console, the tab is on the account you just added, and says so. The account you were in stays signed in.

- **GitHub** and **Google** show their account picker, so you can choose a different identity from the one signed in to github.com or Google.
- If you sign in as an account that is already on this browser, the console switches to it and says so; nothing is added twice.
- A GitHub or Google identity whose verified e-mail belongs to an existing account signs in to that account. The console says which account the tab is on.
- At most **five** accounts can be signed in on one browser. At five, **Add another account** is turned off: sign out of one to add another.

## Switching

When more than one account is signed in, open the account menu, open the list, and choose an account; the current one is ticked. The list works from the keyboard too (arrow keys and Enter).

- **The account belongs to the tab.** Switching in one tab leaves your other tabs where they are, so you can keep one tab per account side by side. A tab keeps its account across a reload.
- **A new tab** opens as the account last used on this browser.
- **Switching takes you to Sessions** in the new account, with nothing of the previous account left on screen.
- **Unsaved text.** If a bot's document open in its settings, or your About you text, has unsaved changes, or files are attached and not sent in New session or in the session's chat on screen, the console asks before it switches. Drafts in New session, in a session's chat, in a bot's chat and in a bot's file open beside its chat are kept per account and come back when you switch back, and so are the answers you have started on an agent's questions in its chat (not those on an Inbox card). Files you attached and have not sent are not kept.
- **Links from outside a tab** (an e-mail, a bot's message in Slack or Telegram) open as the account last used on this browser. If that account cannot see what the link points to, the page says it was not found: switch account from the account menu and open the link again.

The tab's account always shows at the foot of the sidebar. Unread marks and counts in a tab are about the tab's own account only.

## Signing out

- **Log out**, at the foot of the account menu, signs out of the tab's account only. The tab moves to another account still signed in and says which, and the other accounts stay signed in. If no other account is signed in, you go to the sign-in page.
- **Sign out of all accounts**, under the account list (shown when more than one account is signed in), signs every account out of this browser, in every tab.

When an account is signed out in one tab, other tabs on it move to another account and say which. If an account's session expires, it shows **Sign in again** in the list, which opens the sign-in page with its e-mail filled in; the other accounts are not affected.

## One machine, several accounts

A machine you use for several accounts is paired once per account: open **Add host** in each account and run its install command on the machine. A machine that is already a host keeps that pairing and joins the new account too. It shows as a separate host in each account, with that account's sessions only, and one runner serves them all. Its work folder is the machine's, chosen at the first install.

- **Agent logins stay apart, for the agents that allow it.** The first account the machine was paired with keeps the agents' usual logins (`~/.claude`, `~/.codex`). Every account paired after it gets homes of its own for Claude Code, Codex, Grok, Pi, fx, Hermes and Qwen Code, so you sign each of them in once per account, from a session in that account, and a company's Claude Code or Codex subscription never runs a personal session. Which account keeps the usual logins never changes, even if that account is later removed from the machine.
- **OpenCode, Oh My Pi, Muse, ZCode and Antigravity keep one login for the whole machine**: their logins cannot be moved per account, so every account's sessions on that machine use the same one.
- **Commits are signed by the session's creator.** A session's commits carry the name of the person who started it, and their e-mail once it is verified, never the machine's own git e-mail, which could belong to another account.
- On the machine, `oppenheimer-runner identities` lists the accounts it is a host in, first paired first, and `oppenheimer-runner unpair <account>` removes one account. It deletes that account's folder in the work folder with every checkout in it, after naming each path and asking; the other accounts keep their hosts. `oppenheimer-runner uninstall` unpairs the machine from every account.
- **The accounts on one machine trust each other there.** Every account's sessions run as the machine's one user, so an agent in one account's session can read another account's checkouts and agent logins on that machine, as it can read your `~/.ssh`. Pair one machine only with accounts that are all yours. What crosses Oppenheimer itself stays apart: a host, a console tab or a token acts for one account only.

See [Hosts](./hosts.md).

## The CLI, the MCP server and the extension

These sign in with an API token, which is always one account's.

- **`opp`**: one profile per account. `opp login` signs in your first account as `default`, `opp --profile acme login` adds another, and `opp --profile acme …` (or `OPP_PROFILE=acme`) acts as it. `opp profiles` lists them. See [CLI and MCP](./cli-and-mcp.md).
- **The MCP server**: configure one server per account, side by side, each with its own token and name.
- **The Chrome extension**: one account per install, the one whose token you give it in its popup.

## Limits

- The phone app signs in to one account at a time; to use another, sign out and sign in as it.
- Projects and sessions cannot be moved from one account to another.
