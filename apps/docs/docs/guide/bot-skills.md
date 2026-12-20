---
title: Bot skills and commands
description: A bot's skills (saved ways of doing a task, run as /<name>, saved by you or by the bot, which also fixes them with patch_skill, reviews them after real work and tidies them, with pins and archived skills), the built-in skills oppenheimer and /recap, and the built-in commands /goal /usage /loop /schedule.
sidebar_position: 5.5
---

A **skill** is a saved way of doing one task: when it applies, the steps, how to check, what to report. Ask the bot to "save that as a skill", or add one in **Settings → Skills**. Run it by typing `/` and its name in the chat; the bot can also use a skill on its own when a request fits, if you allow that on the skill.

## Skills the bot saves and fixes

A bot also keeps its skills up to date on its own. After a task that took real work and is likely to come again, it may save how it did it as a skill without being asked, at most one a turn, never for a one-off or anything private, and it says so by name. When a step of a skill it followed turns out wrong or out of date, it fixes that step with `patch_skill` once the task is done and tells you. It changes a skill you wrote only when you ask it to; otherwise it proposes the change in its answer. Each save or fix shows as a line in the chat, and the skill is in **Settings → Skills**, marked as the bot's.

After a turn with real work, or the turn after one that used a skill, the bot also rereads the conversation in the background (a few minutes later, on its own model) and may fix the skill it followed, extend one it has, or save a new one. It does this only when **Learn automatically** is on and its skill tools are allowed without asking, and it never changes a skill you wrote. Nothing is said in the chat; the change shows in **Settings → Skills** and in `/usage` as a skill review.

## Tidying, pins and archived skills

Once a day at most, while the bot is idle, it tidies its own skills: it archives the ones it saved that went unused for 90 days, and merges ones that do the same kind of task into one, archiving the others. It never deletes a skill, and never touches a skill you wrote, one you run with `/` and its name, or one you pinned. Pin a skill with the pin button on its row in **Settings → Skills** to keep it out of tidying.

Archived skills are listed apart in **Settings → Skills**, with the skill each was merged into when there is one. The bot no longer sees them and you cannot run them; **Restore** brings one back. A bot keeps at most 50 skills in use; archived ones do not count, and restoring one needs a free place.

## Built-in skills

Every bot also has one built-in skill, `oppenheimer`: before it answers a question about Oppenheimer itself, how to set something up in it, or what bots can do, it reads this guide with `read_oppenheimer_docs`, answers from the pages, and says so when the guide does not cover it. You do not run it; ask your question and the bot reads. No skill of yours can take that name.

A second built-in skill, `recap`, catches you up: type `/recap`, or `/recap` and a topic, or just ask "where are we?", and the bot reads your sessions, your pull requests, your plan and this chat, then answers with where things stand, what is waiting on you and the next move. It only reads. When a session the bot follows finishes, its report ends with a recap of that session, unasked. A Claude Code session does the same when you ask it to recall or catch you up, and ends each task it finishes with one; a Codex session does not yet.

Both are listed in **Settings → Skills** under **Built in**, below your bot's own skills. Open one with its view button to read the instructions the bot follows; built-in skills cannot be edited or deleted. A skill of the bot's own saved under a built-in's name before that name was reserved is listed with the bot's skills instead, and the bot uses that one.

## Built-in commands

Built-in commands work for every bot:

| Command | Does |
| --- | --- |
| `/goal <condition>` | Keep working across turns, with no limit, until the condition holds. When the bot says it is met, a reviewer on the bot's model checks what it showed. The goal pauses, and keeps its place, when a turn of it fails or is stopped (a provider's usage limit whose end is known is waited out, and the goal goes on by itself), after 3 turns that call no tool, when it spends its token budget (if the bot set one) or when the bot says it needs you; **Resume** above the composer or `/goal resume` runs it again. Stop or `/goal clear` ends it. |
| `/usage` | A card with this chat's turns, tokens, cache hits, and plan limits where reported. No prices. Every bot over a range, priced, is Analytics' [Bots tab](./analytics.md#bots). |
| `/loop [interval] [prompt]` | Run a prompt now and every 1 minute to 1 day, or when the bot chooses. One per bot; ends after 3 days, on `/loop stop`, or when the bot ends it. |
| `/schedule <request>` | Save a routine from your words (what and when). `/schedule` alone opens Routines. |

`/plan` and `/grill-me` are planned, not available.
