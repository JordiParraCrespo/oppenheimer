---
title: Bots (Employees)
description: What a bot is and how to create one, its settings (Profile, Instructions with SOUL.md and INSTRUCTIONS.md, Memory, Skills, Permissions, Routines, Home host), model providers and keys, how a bot does code work through sessions, its tools, approvals, and its limits; its skills and commands are their own page.
sidebar_position: 5
---

A **bot** is an LLM worker you chat with. The console calls the section **Employees**; inside it each one is a bot. A bot's loop runs inside Oppenheimer on the model provider you choose, not on a host. It has **no shell, no files and no access to the machine it runs on**. It acts through Oppenheimer's own tools, as you, and never with more access than you have. For work that needs a shell or a checkout, it starts a session on one of your hosts.

## Creating a bot

In **Employees**, press **New bot**. A new bot gets a physicist's name picked at random (Bohr, Curie, Feynman…), a colour and a drawn face (a hat, eyes and a mouth taken from the bot itself, so it keeps it through a rename). The bot is friendly and proactive by default. If your first message asks for something, it just does it, then says its name and asks what to take on. Otherwise it greets you for the time of day, gives its name (call it what you like), says what it can help with, and asks what to take on. A name or job that matches one of your projects ties it to that project, and a job that needs something not connected yet gets an offer to connect it. Tell it what it is for, and it writes its own `INSTRUCTIONS.md` and description, remembers what it learned about you, and offers a first task. One bot per job works best.

The Employees sidebar holds your bots in groups (New group, Move to group) in an order you drag. A bot can also be shown in the Sessions, Automations and Plan sidebars: use the plus on a section's Bots heading, or **Shows in** on the bot's Profile. Its chat opens in place there, the same conversation everywhere.

**Duplicate**, in a bot's menu, copies it right after itself ("Feynman 2") and opens the copy's Profile: its setup (description, model, approval level, home host, Shows in, documents, skills, Permissions), not its chat, memory, routines, channels or "always allow" grants.

## The chat

- Each message starts a **turn**; one runs at a time per bot, and closing the tab does not stop it. **Stop** cancels it. While it runs, **Enter steers** it and **Alt+Enter queues** your message for after.
- After an answer, the empty box suggests your next message; **Tab** writes it in.
- The chat shows the bot's text, an activity line per run of tool calls, cards for what needs you, and a line for every change it makes to itself.
- When a session is behind an answer, a small line over it names the session and says its state; several fold into one line. Press it and the session opens beside the chat, where you read it, write to its agent or switch to its terminal; on a narrow window it covers the chat. **Open on its own page** is in its header.
- The panel at the right (the button beside the wrench) shows the bot: whether its home host is connected, then a tab each for **Activity** (its sessions, routines, latest activity and what it watches), **Permissions**, **Memory** and **Skills**. The last three are for reading, with a link to the settings page that changes them.
- You can send images (PNG, JPEG, GIF, WebP; up to 5 MB, four a message), not to GLM or DeepSeek; a bot can look at one again later. No other file types.
- The composer picks the provider, model and effort, and its meter shows context use and, on a ChatGPT sign-in, the plan's limits.

## Settings

Open a bot's settings from its menu. Every page saves with **Save**.

| Tab | What it holds |
| --- | --- |
| Profile | Name, description, colour, face (pick a hat, eyes and a mouth, or **Use its own face**), sidebar group, Shows in, and the chat history (Export, Clear history). |
| Instructions | Two files read before every message: **SOUL.md** (personality and tone) and **INSTRUCTIONS.md** (its job and rules). Each save is a revision; Revision history can Revert. |
| Memory | Facts it remembers, with who added each. **Learn automatically** lets it save facts without asking. A bot has two memories: its own, which only it reads, for its job (your projects, repositories, folders, hosts, accounts, how you want that work done), and the **general memory** about you, which all your bots read, for what any job needs (your name, language, time zone, how you like to work). Every bot adds what it learns about you there, so all your bots get to know you over time. A fact can also be kept in mind in every chat or looked up only when needed. Up to 500 facts. **Settings → Memory**, at the account, shows what every bot knows about you: an **About you** text you write (up to 4,000 characters), in every bot's prompt and never changed by a bot, and every fact about you your bots learned, newest first, each naming the bot that keeps it; the heading counts them all, the list shows the newest 50 and **Load older facts** shows the next 50. About once a day, with Learn automatically on, the bot **tidies its memory**: it merges repeats, drops what is stale or contradicted and rewrites its own facts as clear sentences, leaving yours word for word. The chat shows a line ("Tidied its memory · 40 facts → 22"); **Tidy now** runs one, **Undo** puts the latest back. |
| Skills | Saved recipes for a task, at most 50. |
| Permissions | Each tool set to Allow, Ask or Off; standing grants; plain-language rules. |
| Routines | Its scheduled and event routines ([Routines and watches](./routines-and-watches.md)). |
| Home host | Where its sessions start when nobody names a machine, or **No home host** (it asks each time). The bot itself always runs in Oppenheimer. |

## Model providers

Keys live in **Settings → Model providers**, encrypted, never shown again; up to ten per provider, used in turn as credit runs out.

| Provider | Models | How |
| --- | --- | --- |
| Anthropic | Claude | API key, or a Claude subscription's token: run `claude setup-token` and paste what it prints as the key; turns are billed to your Pro or Max plan, not the API |
| ChatGPT | GPT | **Connect ChatGPT** with a one-time code; billed to your ChatGPT subscription, not the API |
| OpenAI | GPT | API key |
| xAI | Grok | API key |
| Gemini | Gemini | API key (Google AI Studio) |
| GLM | GLM (z.ai) | API key |
| DeepSeek | DeepSeek V4.1 Flash 1214, V4 Pro | API key |

**Make default** picks the provider new bots start on; without one, the first provider with a key, in the order Anthropic, ChatGPT, OpenAI, Grok, Gemini, GLM, DeepSeek. A bot whose provider has no key cannot answer.

Groq and ElevenLabs keys serve voice only ([Voice](./voice.md)).

## How a bot works on code

A bot answers what its own tools, web search and web fetch can answer. When the work needs a shell or a checkout (tests, a build, a fix) it starts a session: a coding agent on a host, in a known project's repository or a folder it was given, on the host you named, else the project's default, else its home host. Name a model, effort, permission level or base branch ("on Opus 5.5 at high effort, from develop") and it uses them; the rest is the CLI's default, at Auto. Full access is approved session by session, unless the bot is on Full access. It follows that session, is woken when the agent needs input, finishes, fails or looks stuck, looks in while the agent works when something moved (less often the longer nothing does), and reports what the session shows. If a session it started fails because of the host it picked (the agent there not signed in or not installed), it starts the task on another of your hosts that can run it, asking first unless your level lets it; it never moves work off a host you named. It follows a session it prompted or unblocked the same way, and any other it says it will come back to (`watch_session`); a time it names is a follow-up (`check_back`).

It can also prompt a waiting agent, answer its question or permission dialog, stop or restart a session, close one a bot started (`close_session`), read a session's log and conversation, and start cloud sessions. When a session it follows stops on a question or a permission, the bot answers it itself so the work carries on, and says why. On **Full access** it decides even a dialog that would let something destructive run (a recursive delete, a forced push, `sudo`); on **Ask for approval** and **Auto** it asks you first, and such a dialog gets a card of its own, whatever you allowed before. `sessions_list` finds any session of your workspace, closed ones included, by words in its name and log (tasks, prompts, results, notes, questions, failures), not in the agents' own conversations, which stay on the host.

## What else it can do

- **Itself**: edit SOUL.md, INSTRUCTIONS.md, name and description; remember, forget, recall; search its chat.
- **Hosts**: list your hosts with their runner version, and update an online host's runner (`update_host_runner`, as **Update runner** does; it asks first unless your level lets it), which it offers when a feature needs a newer one.
- **Plan**: read projects and tasks; create, edit and move tasks; create and edit projects; move sessions; archive or restore a project.
- **GitHub**: read repositories, pull requests and issues; comment, review, merge, start review sessions, open issues, record CI findings, all in your name.
- **Automations**: list them and their runs. It cannot create or change yours; it manages only its own routines.
- **Other bots**: message one, ask one a task (the answer comes back as a new turn), create one. Chains stop at 3 bots deep and 10 bot-to-bot turns.
- **Mail, WhatsApp and Telegram**: with Gmail connected in **Settings → Mail**, search, read, draft, send, schedule, label, archive and trash mail. Mail a bot scheduled waits in **Settings → Mail**, soonest first, where **Cancel** stops it before it goes; the list shows the first 50 and **Load later sends** the next 50. With a number linked in **Settings → WhatsApp** (held by a host; use a spare number), read chats and send messages. With a bot of yours from @BotFather connected in **Settings → Telegram** (its token stays on the host), read the chats people have with it and answer them; Telegram lets a bot write only to chats that wrote to it first.
- **Work**: web search, fetch public pages, show images from the web, run up to four read-only subagents, ask you up to four questions on a card, `notify` your Inbox, and read this guide (`read_oppenheimer_docs`).

## Skills and slash commands

A bot keeps **skills**, saved ways of doing one task, which you run by typing `/` and a name; it also has built-in skills (`oppenheimer`, `/recap`) and built-in commands (`/goal`, `/usage`, `/loop`, `/schedule`). See [Bot skills and commands](./bot-skills.md).

## Permissions and approvals

The composer's **approval level** is a preset, as for sessions:

- **Ask for approval**: what reaches outside Oppenheimer asks (sessions, GitHub writes, creating bots, sends).
- **Auto** (the default): a reviewer reads each call that would ask against your own messages and instructions, never what the bot read. What you asked for runs ("Auto-approved: …"); anything risky or unasked asks, with its reason. A tool set to **Ask**, an ask rule, or a call that always asks or escalates still asks.
- **Full access**: nothing asks but a tool set to **Ask** and an ask rule.

**Settings → Permissions** overrides any tool with **Allow**, **Ask** or **Off** (Off hides it from the bot).

When a tool asks, the turn ends on a **Needs input** card in the chat and in the Inbox. The card offers: **Approve once**, **Always allow for** the repository, project, session or chat it acts on, **Always allow**, **Deny** (the bot is told and carries on), or **Deny and stop**. Writing to the bot instead dismisses the card. Trashing mail, archiving a project, sending mail, submitting in a browser and sharing a page always ask but under Full access. Merging is approved one call at a time (no **Always allow**). Rules ("Ask me first when…", "Go ahead without asking when…") are checked before an asking call; an ask rule wins.

## Limits

- A turn has no step or time limit: it runs until the bot answers. When it has filled 70% of its model's context window (at most 400,000 tokens) it summarises what came before and carries on. It stops if the model sends nothing for 5 minutes while no tool runs, or if it keeps repeating calls that change nothing. Older history is summarised for the model; the chat keeps every message.
- A bot cannot pair or remove hosts, connect GitHub, Google or Gmail, share sessions, manage API tokens, or delete bots.
- Not available: calendar tools, files other than images, group chats, bot templates, and writing to a bot from mail.
