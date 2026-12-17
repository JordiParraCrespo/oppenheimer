---
title: Several accounts
description: Keeping work apart in several Oppenheimer accounts signed in on one browser, Gmail-style, adding another account from the account menu, switching a tab between accounts, signing out of one or all, what stays separate between accounts, one machine as a host in each account, and the CLI, MCP server and Chrome extension with several accounts.
sidebar_position: 1.5
---

You can be signed in to several Oppenheimer accounts in one browser and switch between them from the account menu, as you would between mail accounts. Use it to keep personal projects apart from each company you work for: each is its own account, with its own sign-in and its own workspace.

## Nothing crosses between accounts

Each account has its own projects, sessions, Plan, bots, automations, Inbox, analytics, GitHub connection, model and provider keys, mail, calendar and messaging channels, settings and hosts. No screen, notification, badge, search or bot in one account shows anything of another, and API tokens you create belong to the account that made them.

## Adding another account

1. Open the account menu at the foot of the sidebar and select your account's row (your avatar, name and e-mail) to open the list of accounts on this browser.
2. Choose **Add another account**. The sign-in page opens.
3. Sign in to the other account, with e-mail and password, GitHub or Google. To make a new account, choose to sign up instead; it goes through first-run like any new account.

Back in the console, the tab is on the account you just added. The account you were in stays signed in.

- **GitHub** shows its account picker, so you can choose a different GitHub account from the one signed in to github.com.
- If you sign in as an account that is already on this browser, the console switches to it and says so; nothing is added twice.
- If the sign-in lands in a different account from the one you meant (a GitHub or Google identity whose verified e-mail belongs to an existing account is linked to it), the console names the account it landed in.
- At most **five** accounts can be signed in on one browser. At five, **Add another account** is turned off: sign out of one to add another.

## Switching

Open the account menu, open the list, and choose an account; the current one is ticked. The list works from the keyboard too.

- **The account belongs to the tab.** Switching in one tab leaves your other tabs where they are, so you can keep one tab per account side by side. A tab keeps its account across a reload.
- **A new tab** opens as the account you last switched to on this browser.
- **Switching takes you to Sessions** in the new account, with nothing of the previous account left on screen. If you have unsaved input (a message you are writing, an open form), the console asks before it switches. Drafts are kept per account.
- **Links from outside a tab** (an e-mail, a bot's message in Slack or Telegram) open as this browser's default account. If that account cannot see what the link points to, the page says it was not found here and offers the account list.

The account always shows at the foot of the sidebar. Notifications, the tab's title count and the favicon dot are about the tab's own account only.

## Signing out

- **Log out**, at the foot of the account menu, signs out of the tab's account only. The tab moves to another account still signed in, and the other accounts stay signed in.
- **Sign out of all accounts**, in the account list, signs every account out of this browser.

When an account is signed out in one tab, other tabs on it move to another account and say which. If its session expires, the account shows **Sign in again** in the list; the others are not affected.

## One machine, several accounts

A machine you use for several accounts is paired once per account: pair it from **Add host** in each account. It shows as a separate host in each account, with that account's sessions only, and one runner serves them all. Each account's agents keep their own logins on the machine, so a company's Claude Code or Codex subscription never runs a personal session. The first account a machine was paired with keeps the agents' usual logins (`~/.claude`, `~/.codex`). See [Hosts](./hosts.md).

## The CLI, the MCP server and the extension

These sign in with an API token, which is always one account's.

- **`opp`**: one profile per account. `opp login` signs in your first account as `default`, `opp --profile acme login` adds another, and `opp --profile acme …` (or `OPP_PROFILE=acme`) acts as it. `opp profiles` lists them. See [CLI and MCP](./cli-and-mcp.md).
- **The MCP server**: configure one server per account, side by side, each with its own token and name.
- **The Chrome extension**: one account per install, the one whose token you give it in its popup.

## Limits

- Projects and sessions cannot be moved from one account to another.
- The phone app holds one active account at a time for the whole app.
