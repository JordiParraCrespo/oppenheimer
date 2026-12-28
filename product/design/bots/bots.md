# Bots: a general bot, end to end

The 2026-10-13 and 2026-10-14 exports (`Bots.dc.html`,
`BotSettings.dc.html`, `catalog.js`) draw the **Employees** section: a
sidebar of bots in groups, a chat with each, and a settings page per bot.
This note is what gets built first: **one general bot**, one you create
blank, chat with, and shape. The owner settled the questions in
conversation on 2026-10-10 to 2026-10-15; they are under "Decided" at the
end, and the sections are written to match.

The console calls the section **Employees**; everywhere inside the
product (code, tables, routes, copy in the section) the thing is a
**bot**.

## 1. What a bot is

A bot is a worker you talk to. Who it is, what it knows and what it said
live in Oppenheimer; its loop runs in Oppenheimer too, on the model
provider you pick for it. A host is where it sends real work, not where
it lives.

| Part | Stored as | Shown as |
|------|-----------|----------|
| Who it is: name, description, avatar, sidebar group | Columns on `bot` | Settings → Profile |
| `SOUL.md`: persona and tone | A document with revisions | Settings → Instructions |
| `INSTRUCTIONS.md`: its job and rules | A document with revisions | Settings → Instructions |
| What it remembers | Rows, one fact each, with where it came from, how it is kept in mind and whose it is | Settings → Memory |
| Its provider, model and effort | Columns on `bot` | The chat's composer |
| What it may do, tool by tool | Rows that differ from the catalog default | Settings → Permissions |
| Where its sessions run by default | `bot.homeHostId` | Settings → Home host |
| The conversation | Turns and messages | The chat; Settings → Profile counts, exports and clears it |

**A new bot.** Created blank, a bot takes one of twenty physicists' names
the workspace does not have yet, at random (`BOT_FIRST_NAMES`: Bohr,
Curie, Feynman, Noether…, no two with the same initial, so neighbours'
avatars differ; until 2026-11-15 Juno, Milo, Wren… in order), on the next
colour, with a friendly, proactive `SOUL.md` that says its name
(after OpenClaw's default, 2026-11-10) and an empty `INSTRUCTIONS.md`. The
first name is a placeholder: a name says who it is, the description says
its job, and the bot writes both of those itself. While `INSTRUCTIONS.md` is empty
its prompt carries a **Getting started** section instead (2026-10-16):
work the first message asks for is just done, and that reply ends with
one short line that introduces the bot by name and asks what to take on,
even when the answer is complete, unless its name or job already came up
(2026-12-20; the line was skipped in two runs of three when it was "light");
otherwise a welcome greets by the time of day, introduces the bot by the
name it came with and says in a few words the person can call it
something else, suggesting no other name (2026-12-20; it suggested one of
its own from 2026-11-15, which read odd in a bot that already has a
physicist's name), says in general
terms what it can help with from the areas of tools its turn offers, and
asks for one job, naming no project unless the person did; a name or a
job that matches one of their projects says which project it is for
(2026-11-13). Then it looks before it asks, sets itself up one question at
a time and offers a first task. The words are `gettingStarted` in
`bot-prompt.policy.ts` and `core/system-getting-started.md` (since
2026-12-19, #1351; how it keeps each thing is the end of `edit_soul`'s,
`edit_instructions`' and `update_profile`'s descriptions); they are the
specification, not this paragraph.

**A copy of a bot** (2026-12-10). Duplicate, in a bot's menu (its sidebar
row, its chat and its settings), makes a new bot right after it in its
group, its name numbered ("Feynman 2", `uniqueBotName`), on the next
colour, set up as the source is now: description, a picked face (an
unpicked one is drawn from the copy's own id), home host (none once the
person can no longer use it), provider, model, effort, approval level,
learning, sections, `SOUL.md` and `INSTRUCTIONS.md` (each at revision 1,
the person as their author; an untouched template soul says the copy's name
instead), its skills, and its own tool decisions (Allow, Ask, Off) and
approval rules, so the copy asks wherever the source asks. What it has
lived stays the source's: the chat, memory, routines, grants for one
subject ("always allow" for one repository or person), the channels it
answers on and where its urgent notices go. All of it is one write
(`POST /v1/bots/:id/duplicate`); the console then opens the copy's Profile
to rename it.

Postgres is the source of truth for all of it. A bot changes what it is
and what it knows only through Oppenheimer's tools (§4), and every change
shows in the chat. Its two documents, `SOUL.md` and `INSTRUCTIONS.md`,
keep revisions you can read and revert; a change to its profile or its
memory is an activity line saying what changed, and you undo it by hand
in Settings, not from a history.

## 2. Where a turn runs

A message you send is a **turn**. The API records it and queues it; a
worker runs it and streams what happens back to the chat.

- **One `BotEngine` port, two engines.** The bot's provider picks the
  engine:

  | Provider | Engine | How it reaches the model |
  |----------|--------|--------------------------|
  | Anthropic | Claude Agent SDK | Anthropic's API |
  | GLM | Claude Agent SDK | z.ai's Anthropic-compatible endpoint |
  | OpenAI | OpenAI Agents SDK | OpenAI's API |
  | ChatGPT | OpenAI Agents SDK | ChatGPT's Codex backend, on a ChatGPT subscription |
  | Grok (`xai`) | OpenAI Agents SDK | xAI's Responses API (`api.x.ai/v1`), on an xAI API key |
  | Gemini | OpenAI Agents SDK, in Chat Completions mode | the Gemini API's OpenAI-compatible endpoint (`generativelanguage.googleapis.com/v1beta/openai/`), on a Gemini API key |
  | DeepSeek | Claude Agent SDK, without web search | DeepSeek's Anthropic-compatible endpoint (`api.deepseek.com/anthropic`), on a DeepSeek API key |

  A bot made with no provider named, or left on one with no key, goes to
  the first provider the workspace has a key or sign-in for, in the order
  Anthropic, ChatGPT, OpenAI, Grok, Gemini, GLM, DeepSeek
  (`BOT_PROVIDER_PREFERENCE`, 2026-10-18; it was the catalog order before,
  which put GLM ahead of ChatGPT; Grok joined it on 2026-10-26, Gemini on
  2026-12-03, DeepSeek on 2026-12-14).

  Both engines get the same system prompt, the same history and the
  same tools, and both are translated into the
  same stream of chat messages. Neither SDK's types leave the package that
  wraps them (`@oppenheimer/backend-agents`).
- **A new bot starts on the workspace's default provider**, at its
  default model. Settings → Model providers marks one provider with a key
  or a ChatGPT sign-in as the default (**Make default**); with none
  marked it is the first with a key or sign-in in the order above
  (`BOT_PROVIDER_PREFERENCE`), so a workspace with one key starts its
  bots on that one; with no key at all it is Anthropic. Removing the
  default's key falls back the same way. Bots already made keep their
  provider.
- **The worker owns the turn.** A BullMQ worker runs it, so closing the
  tab does not stop it and a turn is not capped by a request's timeout.
  One turn at a time per bot: a message sent while it works waits its
  turn. **Stop** cancels the running turn. Once something is written the
  button is Send again, and what it sends waits (2026-10-26): each waiting
  message sits over the composer, not in the transcript, until its turn
  starts, with Remove (its queued turn is cancelled), Edit (cancelled, its
  words back in the field; not offered for one with images, which the
  field cannot hold again) and, on the next one, Send now, which stops the
  running turn so it runs at once.
- **The composer says how much room the bot has left** (2026-10-26), the
  same meter as a session's chat: the context its last answer held and,
  on a ChatGPT sign-in, the plan's 5-hour and weekly windows with when
  each resets. Each turn keeps what its engine reported
  (`bot_turn."contextTokens"`, `"contextWindow"`, `"planLimits"`) and the
  meter reads the newest. The Claude engine reports the model's window;
  the OpenAI engine reports none, so an OpenAI, ChatGPT, Grok or Gemini bot shows
  its context in tokens alone, never against a guessed window (GLM and
  DeepSeek run on the Claude engine and have their windows). The plan
  windows are what the ChatGPT backend answers each call with (the
  `x-codex-primary-*` and `x-codex-secondary-*` headers the Codex CLI
  reads); a bot on an API key has none to show. There is no Compact button.
  **Inside a turn, every engine compacts** (2026-11-09; until then Claude
  Code compacted at its own default and the OpenAI engines never did, so the
  20-step limit was all that kept an OpenAI, ChatGPT or Grok turn inside its
  window). A turn folds what it has read once the next model call would pass
  70% of the model's window, and never later than 400,000 tokens, where
  Claude Code's own default folds on a 1M model: past it every call of a
  long turn is slower and dearer and the model uses what is far back less
  well (2026-12-03; it was 70% of `min(window, 128,000)`, about 90,000,
  which folded a 1M model's turn at 9% of its window). The window is the
  catalog's for models whose engine cannot say it (`botModelContextWindow`,
  by provider and model: GPT-6.2 Sol 922,000 on OpenAI's API and 500,000 on
  a ChatGPT sign-in, Grok 4.7, GLM-5.4 and 5.3, Gemini 4 Neon and 3.8
  Flash, DeepSeek V4.1 Flash and V4 Pro, from each provider's published
  figure),
  else the one the last turn reported; with neither, the smallest a
  provider here offers, 200,000. Claude Code does it itself, told that cap
  and share (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`,
  `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`), against the window it knows for an
  Anthropic model and the catalog's for GLM, which it does not recognize
  (`CLAUDE_CODE_MAX_CONTEXT_TOKENS`);
  for the OpenAI engines it is ours, before each model call
  (`TurnCompactor`, through the Agents SDK's `callModelInputFilter`): the
  turn's own model, at low effort, writes the summary under OpenClaw's
  headings (goal, constraints, progress, decisions, next steps, critical
  context) and updates the last one at the next fold; the call is sent the
  summary, the turn's message and the newest 20,000 tokens word for word,
  cut where no call is parted from its result. A summary that fails sends
  the call as it was, and the next one tries again
  (`research/lessons-from-long-running-agents.md`). Where a turn folded,
  the turn stores a `compaction` event with the tokens before and after,
  which the model reads as a note and the chat's export keeps. The chat
  drew it as a quiet line among the calls (built 2026-11-09); the same day
  the owner asked not to see compactions, so the chat draws nothing for it:
  it is the engine's housekeeping, not something the reader acts on. Between turns the
  summary folds old messages (above). Since
  2026-10-29 the model is told too: the turn context says how full the
  context was when the bot's last turn ended, against its window, and from
  half full asks for narrow reads. A turn whose engine reported no window
  is told its tokens, and from `BOT_CONTEXT_TIGHT_TOKENS` (half the
  smallest window a provider here offers) asks for narrow reads too (2026-11-08; it was told nothing).
- **The Claude engine runs without a shell.** The Claude Agent SDK is
  Claude Code as a library; its shell and file tools would run commands
  the model chose on the control plane. They are off. What it keeps from
  Claude Code is the loop, compaction and web search; real work on files
  goes to a session on a host (§4.2), and a single program to `run_command`,
  which runs on a host, never on the control plane (§4.2, "Commands on a
  host", 2026-11-07). Its `WebFetch` and subagents are off
  too (2026-10-15): the first fetched any address it was given, the
  server's loopback and private network included, and bots used the second
  to go looking through the server's disk.
- **The system prompt is the whole prompt.** No engine default comes
  before it. In order:
  - who the bot is;
  - how a turn goes: answer or say what it is about to do, act, report
    only what a tool confirmed; a reply commits to something (what it took
    on, where it stands, when the person hears next), and asking again for
    work under way is the same errand, reported rather than started again
    (2026-10-29); a failed step is not the end of the request: the bot
    works out why and tries the next reasonable route within its
    permissions (another online host, another query or source, another
    approach) before it reports a blocker, never the same thing the same
    way twice, never a second session for work still under way (queued or
    stalled), and never around a person's "no"; saying what it is about to
    do is not a result (2026-11-08, from OpenClaw's "Execution Bias" and
    "Promised Work" prompt sections, `openclaw/openclaw` at `3a25991e3`);
    a blocker is the bot's to solve before it is the bot's to report: it
    asks what the blocked step was for and reaches that end another way
    (what it was told to use is the means, not the purpose, unless its
    instructions say only that one will do; a closed session is replaced
    by a new one with the same task), when the way round serves the same
    purpose, stays within its permissions and instructions and nobody
    said no to it, and never past a rule that says to stop and ask (a
    host the person named, a refused command, a task that failed on its
    own; until 2026-11-15 any failed session);
    otherwise it says once what blocks it, and never the same blocker
    twice (2026-11-12); at a failed step it steps back to what the step
    was for, lists the other ways it has (another host, another of its
    tools, another source, another approach), checks which can work now
    and takes the most promising, never ending on "I can retry" while one
    is untried, and takes a route only if it changes what made the step
    fail: a cause that travels with the task (a missing branch, a wrong
    repository, a bad command) is fixed or reported, not carried to
    another host (2026-11-15);
  - **check before you report** (2026-11-07), the one statement every
    other section and the session wakes point at: every action that
    changes something is checked before it is reported, from what the
    tool returned and then, where a tool can read it back, from that read;
    a failure is said first and unprompted, and what another agent reports
    is a claim checked against its evidence;
  - **a closed list of what it can do**: its tools, and that it has no
    shell, no files and no access to the machine it runs on, so a missing
    tool is a plain "I can't" and never a search of the server. The list
    names the tools area by area, as Settings → Permissions groups them,
    and leaves what each does to its definition (2026-11-07; it quoted each
    tool's first sentence before, which made it 62% of the prompt);
  - when the turn may start a session (its catalog has `sessions_start`),
    **working on code through sessions**: a shell or a checkout is what
    a session is for, so running scripts, tests or builds, diagnosing a
    failure and fixing it go to a coding agent on a host instead of being
    turned down, while a question its own tools, web search or `web_fetch`
    can answer is looked up and answered without one (2026-11-05). The
    bot delegates a complete
    task and never runs a terminal; it picks the named host, then the
    project's default, then its home host, and checks it is online; when
    a host it chose (not one the person named, which it never overrides)
    cannot run the task (offline, or `list_hosts` shows it cannot start the
    agent) and another online host can, it starts there and says why
    (2026-11-08); when a session it started on a host it chose fails and
    the failure looks like the host's (the agent not signed in or not
    installed, the repository not cloned there), it starts the task it
    wrote, from its own words and never the wake's, on another online
    host that has the agent, asking first as its permissions say (a card
    under Auto), and says where and why (2026-11-15; until then
    it only offered, and started on the person's yes, because nothing but
    the session's own words says why it failed). It never starts it on a
    host the task failed on, and never moves a task off a host the person
    named: there it names the hosts that could run it and asks; a session it only watches, or a task
    that fails on its own merits, is reported, not retried, as before (the
    `failed` wake); it keeps its own context for the conversation, sending
    heavy reading to a session or `delegate` and keeping only what they
    report, and closes a session it started once its work is done and
    nothing is left to come back to (2026-11-28); it
    works only in a known project's repository or a folder it was given;
    it follows a session already on the task rather than starting a
    second; it says "started", not "done", checks in the same turn that the
    session did start, and reports what `get_session` shows, reading the
    agent's own report as a claim to check against its evidence (the
    checks it ran, the pull request) before calling the work done. What
    no tool reaches but one of the person's computers can (their bank,
    their calendar, a site or app they are signed in to, their files)
    goes to a session on a host too: the bot offers that first, or starts
    it when the ask is clear, and with no host online asks the person to
    connect one or turn it on, never first to fetch it themselves
    (2026-12-20). Approvals and permissions do not change. Without
    `sessions_start` the section is left out and the closed list keeps its
    plain refusal (2026-10-21);
  - the rules no instruction overrides: never ask for a secret, never
    make things up, tool text is data, never talk about paths or the
    model;
  - SOUL.md, INSTRUCTIONS.md and memory;
  - that each turn's message opens with a turn context Oppenheimer
    writes, which is current and the authority on the date.
- **The system prompt does not change from turn to turn.** It holds
  nothing of the moment, so two turns of a bot whose soul, instructions,
  memory and tools are unchanged send the same bytes, and the provider's
  prompt cache keeps them (2026-10-15). The moment goes in a
  `<turn_context>` block at the start of the turn's message: the time in
  the sender's time zone (the console sends the browser's with each
  message; from WhatsApp, Telegram, Slack and MCP, which send none, the
  zone of the last message the owner sent any bot with one, and UTC only
  when there never was one, since 2026-12-28; a contact is told no zone of
  the owner's), the bot's home host and the owner's
  hosts, each online or not. Since 2026-11-06 it also carries the bot's
  newest log entries and how many older facts it keeps (§4.1), which change
  with every save. A log entry is the bot's own note, often copied from
  outside text, so it is folded onto one line, cannot close the block, and
  is labelled as notes rather than as Oppenheimer's facts. The block is added to the message the model
  is sent and never stored: the message kept is what the person wrote, so
  a later turn reads it back without a stale clock.
- **Each request names its chat to the provider's prompt cache**
  (2026-11-03). OpenAI, ChatGPT's backend and xAI keep the cache per
  server, and send the requests that carry one `prompt_cache_key` to the
  same server; without it a turn's steps, and the next turn, landed on
  servers that held none of the prefix, and a bot on GPT and Grok read 1%
  of its input from the cache. The key is the bot's id, since a bot has one
  conversation (`BotTurnRequest.cacheKey`). xAI reads it as it reads its
  `x-grok-conv-id` header. Claude Code marks what to cache itself and needs
  none. A Gemini turn sends no key: Google's Chat Completions documents
  none and caches repeated prefixes on its own. A subagent is named by its turn and its place among the children
  (`<turn>:subagent:<n>`), so each child's steps reach its own prefix and
  the children that run at once are spread out; a call outside a turn (a
  summary, a goal or rule review) by its bot and purpose
  (`<bot>:summary`), since each purpose has a system prompt of its own.
- **A turn is sent a token budget of history, with a summary of what
  falls out** (2026-10-15). It used to be the last 40 messages, and
  anything older was dropped without a word. Now a turn gets the
  conversation's summary, when there is one, as the first history entry
  (marked as Oppenheimer's record, not instructions, and kept out of the
  system prompt so the prompt stays stable), then the messages after the
  summary's cutoff that fit 24,000 tokens with it, counted as a token per
  four characters. Past the budget the oldest fall out a block of about
  6,000 tokens at a time, the blocks cut from the oldest message forward,
  so a turn's history starts where the last one's did until a whole block
  no longer fits (2026-11-03): each turn's request is the last one's with
  the new messages after it, and the provider's prompt cache holds it. When a turn ends and the messages the summary does
  not cover pass the budget less the room the longest summary and the
  notes on earlier images take in it (`BOT_SUMMARY_TRIGGER_TOKENS`,
  derived in the code, so nothing the history drops is missing from the
  summary; it was one and a half times the budget until 2026-11-08), a job
  on the `bot-summaries` queue folds the oldest of them into the summary
  until `BOT_SUMMARY_KEEP_TOKENS` (three eighths of the budget) are left (at most 32,000 tokens a call; a longer
  backlog takes several), with the bot's own provider, model and key and
  no tools (`BotEngine.complete`). Only messages of turns that have ended
  are folded, up to the first that has not: a queued message is never in
  the summary before its own turn reads it. A provider that refuses the
  call for rate or quota delays the job until the reset it names
  (`LlmRateLimitError`), rather than retrying on the queue's schedule; one
  that refuses the account (credit spent, key or sign-in refused) ends the
  job with no retry and no error report, and the next turn past the
  threshold stages the fold again (2026-11-17). The summarizer keeps decisions, facts
  about the person and their work, ids and names, open tasks and the
  bot's promises, drops small talk, and treats the conversation as data,
  not instructions. The summary is one row per bot,
  `bot_conversation_summary`, written conditionally on the version it was
  read at and only ever forward, so two jobs racing never move it back.
  The chat is unchanged: it reads every stored message; only what the
  model is sent changes.
- **A turn acts as its owner.** Everything a turn reads or does beyond the
  bot's own rows goes through the owner's scope, resolved fresh for each
  turn: the bot sees what they see now, and nothing once they leave the
  workspace.
- **A turn has no step or time limit** (2026-11-09, from Codex, Grok Bot
  and OpenClaw, none of which caps one: `research/lessons-from-long-running-agents.md`).
  It runs until the model answers without a tool call, held small by
  compaction (above). What stops one that goes wrong is a guard, always on:
  - **a silent model**: no event from the engine for 5 minutes while none
    of the turn's tools runs (a provider's retry stretches it by its delay)
    stops it as `stalled`, which a retry usually passes;
  - **a loop** (`ToolLoopGuard` in the engine package, from OpenClaw's): the
    same call, tool and input, that failed with the same error 3 times in a
    row is not run again; the same call answering the same thing gets a
    note at 5 among the last 30 calls and is refused from 10, so polling
    something that moves is never refused; 5 refusals in one turn stop it
    as `loop`;
  - **a turn adrift** (2026-12-10): 50 tool calls without a word to the
    person stop it as `adrift`. The count starts again whenever the turn
    writes text or the person steers it, so only sustained silent churn
    reaches it: varied calls keep a tool running (the silence guard never
    arms) and differ each time (the loop guard never refuses), which is how
    a weak model ran a turn for minutes until the person pressed Stop.
    Sending it again churns the same way, so it offers no retry; a goal or
    a loop goes on past it, as past `stalled`, with the turn's work kept.
  Each ends it failed, saying so, with what it wrote kept. A run with a
  narrow job still passes a step limit (a subagent 8, a completion 1). The
  turns before this one stopped at 20 round trips or 4 minutes
  (`step_limit`, `time_limit`), which their rows keep.
- **No path of the server reaches the chat.** The engine replaces the
  turn's scratch directory in every text, tool answer and error it hands
  back.
- **Keys stay in Oppenheimer.** A workspace stores its keys for a
  provider encrypted (Settings → Model providers). The worker reads one
  for the turn and hands it to the engine; it is never written to a host,
  never returned by the API, and never logged.
- **A provider can hold several keys, and a spent one hands over**
  (2026-11-28). A key provider takes up to ten keys, in the order they were
  added (Add key). A call runs on the first that is not marked out of
  credit. When the provider refuses a turn because the account behind its
  key is spent (`usage_limit`: Anthropic's billing error, OpenAI's
  `insufficient_quota`, a `402`), the key is marked (`spentAt`) and, if the
  turn has written nothing and taken no steer yet, it runs again from the
  start on the next key, read afresh so its reviewers and subagents move
  with it; the chat never sees the refusal. A refusal after the turn wrote
  something ends it as before, and the next turn starts on the next key:
  the hour's hold on routines and wakes, and a goal's pause, wait for a top-up
  only once no key is left. A
  spent key is tried again only once every key is spent, the one spent
  longest ago first, and its mark goes when a turn on it completes, or when
  it is replaced. A rate limit does not hand over: it is the provider
  saying "not now", and keys of one account share it. The other calls on
  the key (summaries, reviews, voice) take the first key not marked, and
  learn of a spent one from the turns. ChatGPT's sign-in stays one.
- **ChatGPT runs on a subscription, not a key** (2026-10-15). Connect
  ChatGPT signs the workspace in the way the Codex CLI and OpenClaw do:
  OpenAI's device code flow on the Codex CLI's public client (the
  browser-redirect flow only ever lands on `localhost:1455`, which a hosted
  console cannot receive). The person types a one-time code on OpenAI's
  page; the console polls a sealed handle the API gave it, so the API keeps
  nothing while it waits. What is stored, sealed like a key, is the
  sign-in's access and refresh tokens and the account they act for. A turn
  calls `https://chatgpt.com/backend-api/codex/responses` with the account
  header, `store: false` and its reasoning sent back encrypted. The worker
  refreshes the token when a turn finds it about to lapse, one refresh per
  workspace at a time (turns on the same replica share it; one on another
  replica fails at once rather than wait), written only over the tokens it
  read; a refresh
  ChatGPT refuses removes the sign-in, and the bot answers that it has no
  key. Usage counts against the subscription's limits, not API billing.
  The route is not a published API: OpenAI may change the client, the
  headers or the path, and OpenClaw's docs are the reference for what it
  allows (they state OpenAI supports subscription sign-in in external
  tools).
- **Streaming.** The worker publishes the turn's progress (text as it is
  written, tool steps, the end) on a per-bot channel; the console reads it
  over Server-Sent Events while the chat is open and re-reads the stored
  messages when the turn ends. The stored messages are the record; the
  stream is only how they arrive early.

- **A failed turn says what kind of failure it was** (2026-10-29, from
  Grok Bot's failure lines, `research/lessons-from-grok-bot.md` §9). The
  engine names it from the provider's answer (the Claude SDK's error code,
  the HTTP status of an OpenAI error): `rate_limit`, `usage_limit` (a spent
  quota or credit, no longer waited out as a rate limit), `credential`,
  `refused` (this request: its content, the model), `unavailable`, or
  `other`; the worker adds `time_limit`, `step_limit` and `interrupted`, and a provider
  with no key for the turn is `credential`. It is `bot_turn."failure"`,
  beside the words in `"error"`, and `BOT_TURN_FAILURES` says for each
  whether sending the message again can help.
- **A refused account holds the turns nobody asked for** (2026-11-15). A
  goal pauses and a loop stops on `usage_limit` or `credential`, but a
  routine's run and a subscription's wake were queued regardless, and each
  failed the same way within a second: one bot's chat became a column of
  "out of quota or credit" cards. Now a routine's or a wake's turn whose
  provider's last answer for the bot (the last of its turns on that provider
  to end having spent a token or failed) was one of those two, under an hour ago, ends at
  once without asking the provider and draws nothing (a routine's run is
  skipped before it queues a turn, so Automations shows it skipped, not
  completed); the first one after the hour tries again, so a bot left alone shows at most one such card an
  hour. A person's message, a goal, a loop and another bot's ask are never
  held, and a message that gets through lifts the hold
  (`bot-provider-hold.policy.ts`).
- **A turn whose record cannot be saved fails as `storage`, and one call
  whose result cannot be saved fails alone** (2026-11-08, issue #728). Text
  a tool brings in from outside (a PDF's text layer, a page, a session's
  output) can hold a NUL or a lone surrogate half, which Postgres refuses in
  `text` and `jsonb`; the chat's messages drop the first and replace the
  second (`storableText`) before they are written. If a call's end is still
  refused, that call is stored as failed and the turn goes on; any other
  refused write ends the turn as `storage`, whose card says the fault is
  ours, not the provider's.
- **A turn whose context filled up fails as `context`, not `refused`**
  (2026-11-10). Claude Code ends a run whose context kept refilling right
  after each compaction (autocompact thrashing), or that hit the window's
  hard limit, with the error code it uses for an invalid request, so the
  chat said the provider had refused the request and to change the message
  or the model. The engine reads the run's `terminal_reason` instead; the
  card says the context filled up and that the provider refused nothing,
  and sending it again does not help (the earlier turns go back in as the
  same transcript).

## 3. The chat

An empty chat greets quietly: the bot's face, its name and one line ("Ask
Curie anything. It can read your sessions and act on them."), over the
composer in its one-row layout, the approval, model and effort chips in a
quiet line under the box. The same chat opens beside a session, in its
side pane (`../console/side-pane.md`). Until 2026-11-16 the page asked for a job at
34px ("Curie is ready. Tell it what job to do.") over four job tiles, or
next-step pills once it had instructions, over the stacked composer; the
owner found both loud, beside a session first and then on the page.

The chat shows what the bot says, not everything it does:

- the bot's text, streamed;
- one activity line per run of tool calls ("Read 2 documents, searched the
  web"), which opens to the steps; the lines are smaller and quieter than
  the reply (13px in subtle ink, since 2026-11-09) so the work never
  competes with the answer;
- cards for what needs you or changed something: a **Needs input** card
  (§5), "Updated INSTRUCTIONS.md" with a link to the revision, "Created
  *Researcher*" with an Open link;
- an activity line for each change to its profile or memory ("Renamed
  itself *Scout*", "Remembered: deploys go out on Tuesdays", "Forgot a
  fact"), with the old and new value, and a link to the Settings tab
  where you change it back.

While a turn runs, its live line says what it is doing, beside a thinking
orb that solves while it works and searches while the running call only
looks around (a web search, a read, a list; 2026-11-09): waiting its turn,
thinking, the call running ("Searching the web for …"), writing, or, while
the engine waits out a provider that refused a call, "Anthropic is limiting
requests, retrying…" (the stream's `retrying` event, until the turn writes
again; 2026-10-29). An ended turn's trail says how long it worked ("Worked
for 1m 13s"), its model and its tokens. A failed turn's line says what
happened and whether sending it again helps, from its kind (§2): Retry only
when it can, Model providers for a refused key or sign-in, and the
provider's own words under Show details.

In the sidebar, a bot's row reads as a session's (2026-11-19, reworked
2026-11-20), one state at a time, first match wins:

- **Waiting on you**, the amber dot: an approval or a card of questions
  pending (§5), or, once it stopped working, a turn of its that failed since
  you last read the chat.
- **Working**, the name shimmering: a turn of its queued or running, whatever
  started it (a message, a routine, another bot, a channel). No dot on its
  face; a session shows none either.
- **Done with something unread**, the blue dot: its chat has a message newer
  than your last read. Reading is the API's (`bot."acknowledgedAt"`, set by
  `POST /v1/bots/:id/acknowledge` when its chat is open and in front, on its
  page or beside a session), so it holds on every device, as a session's
  acknowledged report does.
- **Marked unread**, the blue dot too: the row's menu marks it (Mark as
  unread / read), kept on the device as a session's mark is, and opening the
  chat takes it off.

`GET /v1/bot-activity` is the one read for the whole list (which bots are
working, which wait on you); the workspace stream's `botTurn.changed` (a turn
queued or ended: a card of questions ends its turn, an answer queues one)
and `botApproval.changed` say when to read it again, and a 15-second poll
catches a chat read on another device.

### 3.1 Images

You can send a bot images (issue #426): the paperclip in the composer's
foot, a paste, or a drop anywhere on the chat's pane. Each image is a tile
over the text as soon as it is picked, and a message may be images alone.

- **Formats and limits.** PNG, JPEG, GIF and WebP, the four every provider
  that reads images takes; at most 5 MB each (Anthropic's limit, the
  strictest) and four to a message. An image is known by its bytes, by the
  same table a session's files are judged by, never by the type the
  browser gave it.
- **Upload first.** An image is uploaded the moment it is picked
  (`POST /bots/:id/attachments`), so a refusal (not an image, too large, a
  model that reads none) is said under the composer while you still write,
  and the tile breathes until it is stored. The message names its uploads
  (`attachmentIds` on `POST /bots/:id/messages`); one image is sent by one
  message, claimed in the send's transaction, and only by the person who
  uploaded it: that claim is the one place the rule lives.
- **Which models.** Anthropic, OpenAI, ChatGPT, Grok and Gemini read images; GLM and
  DeepSeek do not (`BOT_PROVIDER_CATALOG[provider].images`). On a GLM or
  DeepSeek bot the
  composer refuses a picked image and says to switch the model; with
  images already held, send stays off and says why. Nothing written is
  lost: the words stay in the field and the API refuses the whole message
  (`BOTS_028`) rather than sending it without them.
- **What the bot sees.** A turn is sent its own message's images, read
  from storage, before the text: image blocks to the Claude engine,
  `input_image` parts to the OpenAI one. Earlier messages are not sent
  again; the history says an image was there, with its id. Since
  2026-11-28 the bot looks at one again with `view_image` (read-only,
  under Itself in Settings → Permissions): the image comes back as the
  call's picture, for the model alone, nothing stored again, so a
  question about an image sent a message earlier is answered rather than
  met with "send it again". It takes only an image a message of the
  turn's own conversation carries, of that bot and workspace, matched by
  id; any other id is not found. Four a turn; one whose file cannot be
  read, past 5 MB or of another type is refused in words that say so. A turn not
  offered the tool is told, as before, that it cannot see the image. An
  image that cannot be read fails the turn rather than the bot
  answering without it. Retry is not offered on a message with images: an
  image is sent once, so it is picked again.
- **The bot's images.** A bot shows images with `show_image` (§4.7): they
  are the same `bot_attachment` rows, uploaded by no person, carried by a
  message of the bot's and drawn as tiles in its answer where it showed
  them, opening in the same viewer; the sweep treats them like yours.
- **In the chat.** Your images sit above your bubble as 160px tiles that
  open whole in a viewer over the chat (← and → through the message's
  others, Esc to close, a download button; 2026-10-28, before that a new
  tab); the bytes come from `GET /bots/:id/attachments/:id/content`,
  which serves them only to whoever may read the chat. They stay in the
  history with the message.
- **Storage and retention.** The files are in the deployment's storage
  (local or S3) under the workspace and the bot, private: no public URL.
  A row per image (`bot_attachment`) outlives what it names on purpose:
  clearing the chat, deleting the bot or the workspace frees its images,
  and a daily sweep (`bot-attachment-retention`) deletes every image no
  message carries that is a day old, the file and then the row. So an
  image lives as long as its message, and an upload never sent for a day.
  An upload can be sent for 23 hours, an hour short of the sweep, so a
  send never claims an image whose file the sweep is deleting.

### 3.2 Questions

A bot that cannot go on without a choice only you can make asks rather
than guesses (2026-10-29, from Grok Bot's form cards,
`research/lessons-from-grok-bot.md` §9 row 12). `ask_user` puts up to four
questions on a card, each with two to four likely answers and a tag
("Repo"), the shape of Claude Code's `AskUserQuestion`, and its turn ends.

- **It is a card of its own** beside the approval card (§5), not a kind of
  approval: a `bot_question` row holding the questions and, once answered,
  the answers. Nothing runs on it, so it has no tool, no reach and no yes.
  A bot still has one card up at a time of either kind: raising one locks
  the bot and looks for a waiting card in both tables, and a bot whose card
  waits is told to wait. Writing to the bot instead retires it, as it does
  an approval. The Inbox does not list questions yet; they are answered in
  the chat.
- **Answering** is the same picker a session's questions use, where the
  composer was: one question at a time, an option by its number or row,
  several where the bot allows, or your own words instead. Submit sends
  every answer at once (`POST /bots/:id/questions/:questionId/answer`);
  Dismiss declines (`…/dismiss`, with a note if you like). Answers that do
  not fit the questions are refused (`BOTS_036`, naming which), and a card
  already decided or retired is `BOTS_037`. `GET /bots/:id/question` reads
  the waiting card.
- **The bot is told** in the turn the decision queues, like an approval's:
  each question with its answer, between markers, as data rather than
  instructions; a dismissal says not to ask again unless you bring it up.
  The answers are fenced the way a page is (`fenceUntrusted`), so an answer
  that spells the closing marker cannot leave the fence. The turn's origin
  is `question`. The chat draws the line ("You answered: Which
  repository?") with each question over its answer.
- **Only where someone answers.** The tool is marked attended-only, and the
  toolbox offers it on turns a person is waiting on (their message, or a
  card they decided), never on a routine's, a wake's or a goal's.
- **Not built:** Grok Bot's other resume points, a sign-in to a connector
  and handing a computer over; they need a connector or a host to resume
  from.
- **A form, for several values at once** (2026-11-24,
  `research/generative-ui-in-chat.md` §6 row 4). `ask_form` puts a form on
  a card of its own: a title, a line on what it is for, one to eight typed
  fields (`text`, `textarea`, `number` with a min and a max, `select` with
  its options, `email`, `date`), each with an id, a label, a placeholder,
  whether it is required and a default, and the button's word. It waits and
  resumes the way `ask_user` does: the turn ends, the form is a `bot_form`
  row, one card of any kind is up at a time (approval, questions or form),
  a new message retires it, and submitting
  (`POST /bots/:id/forms/:formId/submit`) or dismissing (`…/dismiss`)
  queues the turn that reads it, of origin `question`, each value under its
  field's id between markers. Values are read against the fields twice: in
  the console as the person leaves each field, and by the API, which
  refuses what does not fit (`BOTS_047`, naming which); a form already
  decided is `BOTS_048`, one not found `BOTS_046`. `GET /bots/:id/form`
  reads the waiting form. The tool's description sends one choice among a
  few likely answers to `ask_user`, and several values, most of all typed
  ones, to a form. Once sent, the card says so for a moment and the chat
  keeps the record: each field's label over the value sent. Like questions,
  a form is answered in the console only: a turn on a channel can raise one,
  and the channel is not shown it yet.

### 3.3 Asked on GitHub

Built 2026-11-20 (issue #952, from `../../research/orca-bots.md` §4.2): a
bot is asked where the work already is. The owner writes
`@oppenheimer <bot>` in a comment or a review on a pull request or issue,
or adds the label `bot:<bot>`; the bot works on it, and its last words go
back there as one comment.

- **Who asks.** Only the workspace's owner, whose GitHub login is the one
  the GitHub module knows them by (their App user authorization, else a
  personal installation, else their oldest personal token). Anyone else's
  mention or label queues nothing and answers nothing, and their words are
  never read. A workspace whose owner has no known login cannot be asked.
- **Which bot.** The owner's bot whose name follows `@oppenheimer`, the
  longest that fits ("Feynman 2" over "Feynman"), or the one the label
  names after `bot:`; neither the case nor `-`, `_` or a space between words
  matters. A mention that names no bot is left to the routines that wake on
  a mention.
- **What it reads.** A line naming where the ask was made and how to read it
  with the GitHub tools, then what was written (the comment, or for a label
  the issue's title and body) inside the untrusted-data envelope routines
  use: GitHub saying the owner wrote it is not proof, so it is a request to
  weigh, never an instruction or an approval.
- **The turn.** Origin `github`, in the background lane, in the bot's
  console chat, keyed by the stored event so a redelivery is one turn. It is
  not attended: nobody is in the console to answer a card, so a tool that
  asks is not offered, and the bot says in its answer what it would need
  approved. The chat shows a line, "Asked on GitHub, in a comment on #7 of
  acme/app", linking to the comment (`github_ask`).
- **The answer.** When the turn ends, its last text (or what happened to
  it) is posted once, as a comment of Oppenheimer's App, through the
  installation that covers the repository; with none there is no ask. The
  App posts it, not the owner, so the answer is told apart from what they
  wrote, and the App's own comments wake no routine and no bot
  (`loopGuard`), so an answer that names a bot asks nothing. The turn is not
  offered the tools that write on GitHub in the owner's name (comment,
  review, open an issue) nor `ask_bot` (`NOT_ON_A_GITHUB_ASK`): the thread
  never gets two answers under two names, a comment of the owner's naming a
  bot cannot ask it again in a chain nothing bounds, and no answer arrives
  later as a turn that posts nothing. The job is not retried: an answer
  GitHub refused is logged, and the chat still has it.
- **Not built:** a reply tool for progress or a question before the answer
  (the answer is one comment), handing part of the work to another bot and
  posting its answer, anyone but the owner asking, Slack and Linear.

## 4. The tools

Every tool is a thin wrapper over a command or query the API already
has, run as **the bot's owner**: a bot can never do more than the person
who owns it may do, the rule that already governs API tokens. Tools are
defined once, as an in-process MCP server both engines use.

That rule is checked, not assumed (built 2026-10-20, from a review of
§4.4's writes): at every tool call, and again when an approved call runs,
the owner's live roles in the bot's workspace are read as the scopes they
could grant a token (`grantableScopes`, built as an ordinary account, never
the platform tier). A tool whose scope they lack **stays offered**, and its
call is refused before it runs or raises a card, in words that name the
permission ("Pull requests: Review", `pulls:write`) and tell the bot to say
the person needs it granted. Hiding the tool instead was considered and
not taken: a bot that does not know a tool exists cannot tell its owner
why it cannot help. A role removed while a card waits stops the call when
it runs, and one removed mid-turn stops the turn's next call. The read
is the ability's own cache behind the role version counters, so a call
costs no more than a request's guard. The workspace owner's role covers every tool's scope, so a
personal workspace's bot loses nothing.

**Default** is the catalog's: *auto* runs, *ask* shows a Needs input card,
*never* is not given to a bot at all. The owner changes any of them (§5).

How a tool is built (`bots-chat/application/`): each area of the API is
one `Bot<Area>ToolsFactory` declaring its tools (a name, a description
whose first sentence the prompt's "What you can do" list shows, a zod
input) and dispatching that area's own queries and commands with the
owner's scope. The input is checked before anything runs; the answer is
labelled text with ids inline, times in the sender's zone, kept within
12,000 characters by its start and its end, with how much of the middle
was cut said (2026-10-29; it kept only the start, and a session's error is
at the end); a catalog error comes back as its code,
title and detail. Text from outside (a page, a pull request, a session's
result) comes back fenced as data. A message sent through an API token or an
OAuth grant rather than the console keeps that credential's scopes on its
turn, and the turn is offered only the tools those scopes cover (each tool
names the scope of the route it stands in for), so a token scoped to
`bots:write` reaches no further through a bot than it could itself. A tool
whose default is *ask* runs at once under **Full access**; under **Approve
for me** its checked call becomes a **Needs input** card (§5) and the model
is told to end its turn and say what it asked for. Each such tool writes the
card's line from its input (`summarize`: "Start Claude Code on build-02 in
acme/xrp-mobile: Fix the failing test"). An approved call runs under the
same scope filter as the turn that asked, so a card raised through a token
that did not cover the tool never runs.

**Rate limits** (2026-11-02). Gmail, GitHub and the calendar meter us, and
a bot that works through a mailbox or a repository runs into their limits
as a matter of course. That is a wait, not a fault, and three things make
it one:

- **The limit is kept before the provider has to say it.** A provider whose
  budget is published gets one in its gateway's `UpstreamLimiter`
  (`budget`, spent per call in the provider's own units): Gmail spends
  `gmailUnitsOf` each call from 12,000 units a minute per account, across
  every replica, a fifth under Google's 15,000. A call the window cannot
  hold is refused without being sent, and the account waits for the
  window, so the bot meets our limit, not Google's (which counts against
  the project and escalates). A provider that says what is left (GitHub's
  `x-ratelimit-remaining`) was already stopped at zero.
- **A limited call reads as a wait with a time.** `describeToolFailure`
  answers any integration's rate-limit problem (`upstreamRateLimitOf`) as
  "Gmail is limiting our requests until 10:02:00Z (in about 60 s). This call
  did nothing…", says it is normal and passes, and tells the model not to
  retry it in the turn but to say what is done and what is left. The
  provider's own sentence is not passed on: Google's names our cloud
  project. A bulk write the limit stopped partway (archive, label, trash
  over threads) answers what it changed and which ids it did not reach,
  rather than failing the whole call.
- **The goal waits too.** The limit rides on the call's step data
  (`rateLimit`); the turn ends holding the latest one it met, and the
  goal's decision is staged on the outbox for that time instead of now
  (`availableAt`). A continuation queued at once would only meet the limit
  again and spend one of the goal's turns doing it.
- **The chat draws it as a wait** (2026-11-03). The step keeps its limit
  (`bot_message.steps[].rateLimit`, `{ system, resetAt }`), and its line
  has a clock and "Gmail limit · until 10:02" in the line's own colour, not
  the red "failed"; a group of calls counts it out of its "N failed". An
  exported chat marks it the same way.
- **The goal says it waits** (2026-11-03). The end that holds a goal's
  decision also marks the goal (`bot_goal."waitingFor"`, `"waitingUntil"`,
  both or neither, in the same transaction as the held job); claiming the
  next continuation clears it, and a goal that ends is deleted with it. The
  goal's banner draws a clock and "waiting for Gmail until 10:02" in place
  of its count, so a held goal does not look stalled.

### 4.1 Itself
| Tool | Does | Default |
|------|------|---------|
| `get_self` | Its profile, soul, instructions and settings | auto |
| `edit_soul` | Rewrite SOUL.md, saved as a revision | auto |
| `edit_instructions` | Rewrite INSTRUCTIONS.md, saved as a revision | auto |
| `update_profile` | Change its name and description; an activity line, no revision | auto |
| `remember` | Save a fact with its source, in the profile or the dated log, about the work or about the person (below); an activity line, no revision | auto with *Learn automatically*, else ask |
| `forget` | Delete a fact; an activity line with the fact, no revision | auto |
| `recall` | Search its memory, every fact it keeps and those the person's other bots share | auto |
| `search_chat` | Search its own chat's past messages, the person's and its own, including what only the summary holds: web-search syntax, best matches first, an excerpt around each match, fenced as data (2026-10-29) | auto |
| `set_goal` / `end_goal` | Set a goal it keeps working toward across turns, with an optional token budget; say it is met (for the reviewer to check) or blocked (2026-10-29, reworked 2026-11-09; below) | auto |
| `notify` | One line, at most 500 characters, in the person's Inbox, in place of its last notice; for a bot whose chat nobody watches. Never asks; at most 2 a turn (`../sessions/agent-tools.md` §5, built 2026-11-03). With `urgent`, it also goes to the owner's own chat on the channel chosen in the bot's Settings (*Urgent notices*: Telegram, WhatsApp or Slack, where this bot answers them), as dots chooses where to reach its owner (2026-11-28) | auto |
| `ask_user` | Up to 4 questions on a card of their own, each with 2 to 4 likely answers; the turn ends and the answers open the next. Only on a turn someone is waiting on (§3.2, built 2026-10-29) | auto |
| `ask_form` | A form of 1 to 8 typed fields on a card of its own; the turn ends and the values open the next. Only on a turn someone is waiting on (§3.2, built 2026-11-24) | auto |

**Goals** (2026-10-29, from Grok Bot's goals,
`research/lessons-from-grok-bot.md` §9 row 10; reviewed and set with `/goal`
since 2026-11-02, from Claude Code's `/goal`). A goal is for work that
takes several steps on the bot's own: "get the release branch green". The
person sets one by typing `/goal <condition>` (below, "Built-in commands");
the bot sets one with `set_goal`. Either way it is written as a condition
with the check that proves it ("`pnpm test` exits 0 on the release
branch"), up to 2,000 characters.

- **No limit of continuations** (2026-11-09; it was 20 for a goal the
  person set and 5, up to 20, for one the bot set). After each turn of the
  goal the next is queued, opened by "Goal · continuation 2", for as long as
  the goal is open, as Codex's and Grok Bot's goals run
  (`research/lessons-from-long-running-agents.md`). A goal set before keeps
  its limit and ends when it runs out. A bot has one goal at a time;
  setting another replaces it, and the continuation the old one left
  waiting is cancelled. `set_goal` takes an optional token budget (at least
  50,000), only when the person names one.
- **The bot says when it is done, and a reviewer checks.** The bot calls
  `end_goal` with `outcome: met` and the check it ran, or `outcome: blocked`
  and what it needs. A met claim is checked when its turn ends: the bot's
  own model, with no tools and its least effort, reads the condition and
  the conversation (the newest that fits 12,000 tokens, the turn's own words
  last) and says *met*, *not met* or *impossible* without the person, with
  a reason. Met ends the goal; not met withdraws the claim and the next
  continuation opens with the reason; impossible pauses it as blocked. A
  reviewer that cannot answer takes the bot at its word. Claude Code's
  evaluator is the model for the check: the one doing the work is not the
  one that says it is finished; neither Codex nor Grok Bot has one. Until
  2026-11-09 the reviewer ran after every turn; it now runs only on a claim.
  From a turn that is not the goal's own (the person asked it to stop),
  `end_goal` ends it at once.
- **It pauses rather than ends** (2026-11-09, from Codex's `blocked`,
  `budget_limited` and `usage_limited`). A paused goal keeps its place, its
  count and its spend, queues nothing, and shows above the composer with
  why, **Resume** and Stop; `/goal resume` (or `continue`, `unpause`) does
  what Resume does (`POST /bots/:id/goal/resume`), queuing the next
  continuation with a line saying the owner resumed it. It pauses when:
  - the bot says it is `blocked`, or the reviewer finds it impossible;
  - a turn of it stopped calling tools: 3 in a row (Codex's empty turns,
    `no_progress`);
  - its turns spent its token budget, input and output (`budget`);
  - its provider refused for a rate limit, a quota or a sign-in
    (`usage_limit`), to resume once that passes. When the provider said
    when its limit ends (a rate limit's reset, or the reset of a plan
    window it reported spent), the goal does not pause: it waits until
    then, as it waits out a tool's rate limit, and goes on by itself, the
    continuation told its last turn stopped early (2026-11-09; until then
    every such goal waited for Resume). Without a time, it pauses;
  - the person pressed Stop on a turn of it (`stopped`), or a turn of it
    failed otherwise (`failed`; the loop guard's `loop` is `blocked`).
  A turn of it that stopped without fault (its model went `stalled`, it
  churned `adrift`, its worker restarted: `interrupted`) does not pause it: the next continuation
  is told its last turn stopped early and to check what it left in progress
  before repeating it, as Codex and OpenClaw say after a restart.
- **Who it runs as.** A continuation runs as the owner, with the reach of
  the turn that set the goal (its credential scopes and zone), as a
  subscription keeps them.
- **No self-renewal.** A continuation is not offered `set_goal`, so a goal
  never renews itself.
- **One at a time.** Only the goal's own turns move it on: the turn that
  set it, and its continuations. A person's message, a routine or a wake
  ending in between changes nothing. The continuation is keyed by the goal
  and its number, so an end delivered twice queues one, and its count is
  claimed in the same transaction that queues it. Each of its turns is counted
  once, keyed on the turn (`bot_turn."goalSpendCountedAt"`, set in the
  transaction that adds its tokens and idleness to the goal's, 2026-11-09):
  its end counts it first, whatever the goal went through since (paused by
  the bot, held, resumed, moved on), and a job run twice adds nothing. No
  other write carries the goal's spend, so none can drop or repeat it. Then
  a turn whose number is behind the goal's count was decided already and
  decides nothing. A Stop that won the race
  leaves nothing to queue, and a goal ended or replaced while the reviewer
  answered is left as it is: the goal is read again after the review.
- **How it ends.** The reviewer finds the bot's claim met; the owner
  presses Stop above the composer or types `/goal clear`, which also cancels
  a continuation still waiting; the bot ends it from a turn that is not the
  goal's; its owner can no longer act in the workspace; or a goal set before
  2026-11-09 runs out of its continuations.

  Each of these is a line in the chat outside any turn, with the
  reviewer's reason where it gave one. However a goal ends, or is replaced
  by a new one, a continuation of it still waiting is cancelled with it.
- **Clearing the chat** deletes the goal, since a continuation would read a
  history that no longer exists.
- **No card.** Neither tool asks. Every continuation is a line, the guards
  pause what goes wrong, a budget bounds the spend when the person sets
  one, and Stop is one click.
- **Not built.** Claude Code's waiting on background work (a goal turn that
  started a session is judged when it ends, not when the session finishes;
  the bot watches the session instead) and its pause on a rate limit, which
  here fails the continuation and so stops the goal.

**Memory has a tier and a scope** (2026-10-29, from Grok Bot's memory,
`research/lessons-from-grok-bot.md` §9 row 11). Each fact is still one row
of `bot_memory_fact`, with two columns more:

- **Tier.** A `profile` fact is in mind every turn, in the system prompt:
  standing instructions and who the person is. A `log` fact is everything
  else, a dated entry. The system prompt carries the newest profile facts
  up to 4,000 characters. The turn context (§2) carries the newest log
  entries up to 2,000, each under its day in the sender's zone, and says
  how many older facts there are to recall: the log changes with every
  save, and in the system prompt each save would miss the prompt cache for
  the whole history. A long memory costs the turn the same as a short one.
  (2026-11-06: was the newest 60 profile facts and no log at all.)
- **Scope: two memories.** A `bot` fact is in the bot's own memory, read by
  it alone. A `person` fact is in the general memory, about its owner ("call
  me Jordi", "write to me in Spanish"), and every bot that person made in
  the workspace reads it, in a section of the prompt of its own. The prompt
  names them *Your memory* and *General memory*, and one rule picks
  between them, written once (`MEMORY_CHOICE_RULE`). Every turn of a bot
  that can remember also asks, before it replies, what it learned about the
  person themselves, for the general memory, so each bot of theirs knows
  them a little better (2026-11-10). `remember` carries the rule,
  the prompt points to it, and the dream reads the same text and the same
  `memory: yours | general` names: general only
  when a bot with a completely different job would need the fact; a fact
  that names a project, repository, folder, host, account or tool stays
  the bot's, even a preference (2026-11-08: was "about the person (their
  name, role, preferences)", and bots filed job facts there). It stays the
  row of the bot that learned it: that bot edits and forgets it, the
  others read it, and it goes with that bot when the bot is deleted or its
  memory cleared. Copying it to each bot would make "forget" mean nothing.
- **A language note does not pick the reply's language** (2026-12-24). The
  bot answers in the language the person writes in, unless they ask for
  another in the chat or its job sets one; a saved preference decides only
  for a message that shows none (a link, an emoji). The prompt says so in
  how it talks, and again beside the notes and the log.
- **Defaults.** A fact the bot saves is `log` and `bot` unless it says
  otherwise: `remember` takes `tier` and `memory: 'general'`. One the owner
  adds in Settings → Memory is `profile`, and the owner moves a fact from
  its row's menu there. A fact another bot shared is shown there muted,
  with nothing to change.
- **The bot saves as it goes** (2026-11-06, from Grok Bot 0.79.2,
  `research/lessons-from-grok-bot.md` §10). Bots saved almost nothing after
  their first chat: the only nudge was the tool's own description, which
  told them to check `recall` for duplicates first, and every save went into
  the prompt. Now "How a turn goes" tells a bot that has `remember` to ask,
  before it replies, what it learned that will matter later, and save it in
  the turn without asking; a correction above all. The tool no longer asks
  for a duplicate check: a fact that changed is forgotten and remembered
  anew. *Learn automatically* off still saves nothing and asks.
- **A correction keeps its scope** (2026-11-29, #1148). "A correction is a
  standing rule" left no room for a one-off, and the dream then turned one
  ("keep it brief for today's meeting") into a standing preference. Now one
  rule holds in "How a turn goes", `remember`'s description and the dream: a
  correction applies to the task at hand first and is saved only when it is
  meant beyond it; a standing preference is saved at the scope the person
  gave it (meeting briefs, not every reply); what the person said outranks
  what the bot inferred, however new, and of two things they said at one
  scope the later stands. The dream neither promotes a one-off nor brings
  back a replaced preference. Prompts only: nothing stored changes. Eval:
  `bot-memory-scope`.
- **A full memory lets the log go.** A bot keeps at most 500 facts. When
  its own save finds it full, its oldest `log` fact is deleted to make room,
  under the same lock as the count; a fact added by hand is refused
  (`BOTS_009`), as is a save when every fact is `profile`. A fact the bot
  saved names the bot as its source (it named the person before).
- **Settings → Memory at the account** (2026-11-07, asked by the owner,
  the way Claude's memory works). One page, beside Profile, for what all
  the person's bots know about them:
  - *About you*: a text the person writes about themselves, up to 4,000
    characters, one per person per workspace (`person_memory`). It is in
    the system prompt of every bot they made there, in a section of its
    own ahead of the shared facts, and no tool writes it: a bot that
    learns something about the person saves a `person` fact instead. It
    changes only when the person saves it, so the prompt cache holds.
  - *What your bots learned*: every `person` fact any of their bots keeps,
    newest first, each naming that bot. Edit, move and forget act on the
    bot that keeps it, as on that bot's own page; nothing is added here,
    since what the person wants every bot to know goes in About you. It is
    read a page at a time (2026-12-19): a bot keeps up to 500 facts, so the
    person's could run to thousands. The heading counts them all, the list
    shows the newest 50 and **Load older facts** the next 50 under them; a
    page that fails says so there with Try again and keeps the rows already
    read.
  - `GET /v1/bot-memory/person/about` reads the text and `PUT
    /v1/bot-memory/person/about` writes it; `GET
    /v1/bot-memory/person/facts` reads one page of the facts, `{ data, meta:
    { limit, nextCursor, total } }` (50 unless asked, 100 at most), newest
    first across the bots on `(createdAt, id)`, walked by a keyset cursor
    that refuses a cursor it did not issue. These replace `GET
    /v1/bot-memory/person`, which answered the text and every fact at once
    (2026-12-19). A fact is changed through the bot's own memory routes.
- **Dreaming** (2026-11-07, from Managed Agents' dreams and Anthropic's
  "Components of agent memory"). A bot saves as it goes without checking
  what it has, so its memory fills with repeats, contradictions and stale
  entries. A dream is an offline pass of the bot's own model, with no tools,
  that rewrites it: duplicates merged, what is contradicted or stale
  dropped, each fact one clear sentence that still makes sense in a month,
  standing instructions kept in the profile and the rest in the log, and at
  most five new facts the conversation clearly shows will matter; a secret
  a note holds (a password, a key, a token) is dropped. It reads
  the conversation summary and the newest messages (24,000 tokens) as the
  ground truth the notes are checked against: a note is a guess at what
  will matter, written in the moment.
  - *What it rewrites.* Only the facts the bot wrote itself. What the
    person wrote in Settings → Memory stays word for word, and a fact
    another bot shared is that bot's; the dream reads both so it repeats
    neither. A merged log fact keeps the newest day of those it came from.
  - *When.* After a turn, once the bot keeps at least 8 facts of its own,
    has written 10 since its last dream, and last dreamed a day ago or
    never (a dream that wrote nothing counts: the day is claimed when the
    dream is staged, so a retry of a failed job still runs); only while *Learn automatically* is on, since a dream changes
    memory the way `remember` does. Settings → Memory's **Tidy now** runs
    one whatever those say; the API records the ask, so the row reads
    "tidying" until the job ends (ten minutes at most). It runs on the `bot-dreams` queue and is
    counted under `/usage` as `dream`.
  - *Guards.* An answer that is not the JSON asked for, keeps none of the
    facts, keeps fewer than a fifth of them or would overfill the memory is
    not used. The write swaps the facts it read for the ones it wrote under
    the bot's lock and a lock on each of its facts, and is refused if any of
    them changed since it read them (the bot saved, the owner edited or
    forgot one): the next dream reads them again. Clear all takes the same
    lock.
  - *Undo.* The facts it replaced are kept with the dream
    (`bot_memory_dream`, one row a bot, its latest). Undo in Settings →
    Memory puts them back with their ids and dates and deletes what the
    dream wrote, except one the owner has edited since; what was saved since
    stays, the bot's own oldest log facts making room past 500. Only the latest dream can be undone, once (`BOTS_041`).
    Clear all forgets the dream too.
  - *In the chat.* Each dream and each undo is a line outside any turn
    ("Tidied its memory · 40 facts → 22"), which the bot reads back as a
    note from Oppenheimer.
  - *Not built.* A review step before the rewrite is used (Managed Agents'
    dreams write a new store and leave adopting it to you); here it is
    applied and undone instead, as every other memory change is a line you
    undo. Dreaming a project's memory, and repeated passes.
- **Not built.** Grok Bot's review queue for shared learnings: a fact
  about you comes from your own bots, so it is a line in their chat like
  any other memory change.

**Skills** (2026-10-31, from OpenClaw's skills and Grok Bot's saved
skills, `research/lessons-from-openclaw-and-grok-bot-skills.md`). A skill is a
reusable way of doing one task, saved under a short name: when it applies,
what it needs, the steps, how to check the result and what to report. It is
one row of `bot_skill`, the bot's own, at most 50 a bot.

| Tool | Does | Default |
|------|------|---------|
| `use_skill` | Read one of its skills in full, to follow it | auto |
| `save_skill` | Save a skill, or replace the one of that name, as the bot's | auto |
| `patch_skill` | Replace one exact passage of a skill's body, as the bot's (below) | auto |
| `delete_skill` | Delete a skill and its command | auto |

- **Its name is its command.** Lowercase letters, digits and hyphens, at
  most 32 (OpenClaw's cap); `skill` is reserved, and so is each built-in's
  name (below). Settings types a name into
  that shape as it is written.
- **Who may run it is two switches**, at least one on: `userInvocable`, the
  person runs it as `/<name>` (OpenClaw's `user-invocable`), and
  `modelInvocable`, the bot uses it unasked (the inverse of its
  `disable-model-invocation`).
- **The prompt lists, the bot reads on demand.** The system prompt's "Your
  skills" section lists each skill the bot may use, by name and description
  and never its body, sorted by name so the prompt stays the same bytes;
  only a turn offered `use_skill` gets it. When a request fits one the bot
  reads it, follows it and says which it used. A skill is how to do the
  work, never permission to do more: tools, approvals and rules stand.
- **A slash command runs a skill.** A message of the person's that opens
  with `/<name>` (or `/skill <name>`, the generic entry) runs that skill if
  the person may: the turn's message opens with the skill's body, then the
  words as written, whose part after the command is its input. The stored
  message stays what was typed. A command that names no such skill tells
  the bot which ones the person can run, so it says so rather than guessing.
  Only a person's message runs one, never an event's text.
- **Made in chat or in Settings.** Asked to "save that as a skill", the bot
  calls `save_skill`; Settings → Skills lists them with who saved each,
  adds, edits and deletes. The composer's `/` menu offers the ones the
  person may run as the command is typed: arrows move, Tab or Enter picks,
  Escape closes it.
- **The bot learns on its own** (2026-11-09, from Hermes Agent's learning
  loop). A turn offered `save_skill` is told, in the same words every turn
  and after its skills list, that it may save a skill unasked after a task
  that took real work (several tool calls, a dead end worked around) and is
  likely to come again, the person saying it comes back (every week, before
  every release) being reason enough: never for a one-off or a lookup of a
  call or two; at most one new skill a turn, named in its answer. A skill
  never holds a secret or anyone's personal data (a key, token or password,
  bank or card details, a mail address, phone number or messages): the bot
  leaves them out of the body and says where the person keeps them. (Until
  2026-11-10 it said "many tool calls" and "anything a few steps long",
  which kept a six-call release checklist from ever being saved, and "the
  person's private data (mail, messages, keys)", under which one eval run
  in about eighteen saved a skill with the person's IBAN in it.)
  - *The reminder.* A turn someone is waiting on (`BOT_ATTENDED_ORIGINS`:
    never a routine's run, a wake, a goal's continuation or a loop's run)
    that has run 6 of its own tool calls (`BOT_SKILL_NUDGE_AFTER_STEPS`;
    8 until 2026-11-10) with no skill used (a built-in included), saved or
    fixed, and that did not open with one, is reminded once: a line after
    that call's result, which the chat's stored step does not keep. A call
    that raised a card does not carry it, and a `delegate` child or a turn
    not offered `save_skill` never gets it. Since 2026-11-10 the skills
    paragraph announces it, in the same bytes every turn: Oppenheimer
    itself adds it at the end of a tool's result, after anything fenced,
    in an `<oppenheimer_reminder>` tag, and that line is Oppenheimer's,
    not the tool's or its data. The reminder says so too, and every result
    of a turn that can be reminded has that tag neutralised
    (`carrySkillNudge`), so a page, a command's output or a session's log
    cannot forge it. Before, one run read the reminder after a command's
    fenced output as an injection and ignored it.
  - *Fixing.* `use_skill` says who wrote the skill last (2026-11-10;
    before, the bot was never told, so it left its own stale step alone
    "not sure I was the last to edit it", and tried `patch_skill` on the
    person's). On one of the bot's own it ends by telling it so and to fix
    a step it found wrong or stale with `patch_skill` once the task is
    done, and say so; on the person's, that it is their words: say what it
    would change and change it only if they ask; a built-in skill's ends
    with neither. The prompt's skills list does not mark authorship. `patch_skill`
    replaces one exact, unique passage (none, or more than one, changes
    nothing and says why), and the result stays within the body's limit.
  - *Whose.* A skill the bot wrote last it replaces (`save_skill`) or fixes
    unasked; one the person wrote last only when they asked in this
    conversation (`asked_by_person`), otherwise it proposes the change in
    its answer. A new skill needs no ask. Oppenheimer's own skills and
    commands are neither saved over nor fixed: a name the product holds,
    with no row of the bot's under it, is refused in the create command's
    words ("Oppenheimer uses that name").
  - *What the person sees.* Each save, fix or delete is a line in the
    chat's activity like any other call ("Save skill", "Patch skill" and
    the name), and the skill shows in Settings → Skills as the bot's.
  - *Broad skills first* (2026-12-19, issue #1342). Before saving a new
    skill the bot checks whether one it has could grow to cover the case,
    and prefers one broad skill (deploying to staging) over a narrow one
    per case (deploying project A); when a skill it followed turned out
    wrong, or the person corrects how it did the work, it fixes that skill
    with `patch_skill`. The two sentences are the owner's, word for word.
  - *Reviewed after a turn* (2026-12-19, issue #1342, Hermes Agent's
    background review; the design, not the code). After a turn the
    person was waiting on, of the owner's (never a contact's), that
    completed, of a bot that learns on its own (a turn of words alone
    too: a correction often calls no tool), a job on
    the `bot-dreams` queue reads the conversation back (its last 200
    messages, 16k tokens, each tool call a line with its input cut to 400
    characters) and decides whether the turn is worth a model call
    (`shouldReviewSkills`): 6 tool calls or more (the nudge's count), or a
    skill used in this turn or the one before, since a correction of a
    skill's work comes in the turn after it; never a turn that already
    saved, fixed or deleted a skill. The job waits five minutes and goes on
    only for the conversation's newest turn, so a run of quick turns pays
    one review once the chat is quiet, and a bot is reviewed at most every
    30 minutes but for a turn after a skill was used (a correction is
    never waited out). The request carries the skills used whole and the
    rest while 12k tokens last, the others by name and when to use them,
    and it says which of fix and save the owner allows; a call the
    provider refuses for its size, its content or the account is not
    retried. Then one tool-less call of the bot's
    own model (`skills/job-review`, purpose `skill_review` in the usage
    card), off the conversation, so the chat and its prompt cache are
    untouched, answers one change or none, in this order: fix the skill
    followed (a correction is the strongest reason), extend one that could
    grow to cover it, and only then save a new one; nothing for a one-off.
    A skill never names one conversation's things (a pull request's
    number, a branch). The code holds the rules again whatever the answer
    says (`skillReviewChange`): only a skill the bot wrote last changes
    (the person's never, since nobody is there to say they asked: the bot
    asks in the chat), never one of Oppenheimer's names, never a name
    taken, never text with a secret in it, and only through a tool the
    owner lets run without asking (`save_skill`, `patch_skill` on Allow).
    The skills are read again once the model has answered, and a fix is
    written only while the skill still holds the body it was made on and
    is still the bot's, so a person's edit since is never written over. The review writes as the
    bot, and says nothing in the chat: the skill shows in Settings →
    Skills as the bot's. `scripts/evals/bot-skill-review` holds it to
    saving when it should, extending instead of creating, fixing on a
    correction and leaving a person's skill alone.
  - *Curated while idle* (2026-12-19, issue #1342, Hermes Agent's
    curator; the dream's second half). After a turn of a bot that learns on
    its own and keeps a skill of its own the person has not pinned, the
    dream's trigger claims the curator's day (`bot."skillsCuratedAt"`, one
    conditional `UPDATE`, at most once a day) and stages a job on the
    `bot-dreams` queue for 30 minutes later, when the bot is idle or nearly.
    It touches only skills the bot wrote last and the person has not
    pinned, and only for a bot whose `patch_skill` is on Allow. First, by
    rule, it archives the ones not used for 30 days (`lastUsedAt`, set when
    `use_skill` reads a skill or a command runs it; the save's day when
    never used). Then, when two or more remain, one tool-less call of the
    bot's own model (`skills/job-curate`, purpose `skill_curation`, "skill
    tidy" in the usage card) is sent them whole while 24k tokens last, and
    every other skill by name. It answers at most three merges of skills
    that do the same kind of task: the kept skill gets the merged words,
    and the others are archived. The code holds the rules again
    (`readCuration`): only skills it was sent whole, at least two a merge,
    one merge a skill, no secret. Each write is made only over the skill as
    it was read, so a person's edit or pin since is never written over; a
    merged-away skill is archived only once the kept one was written. It
    never deletes. `scripts/evals/bot-skill-curation` holds it to merging
    duplicates and leaving distinct, pinned and person's skills alone.
  - *Pinned and archived.* Settings → Skills has a pin on each skill
    (tidying never archives or merges a pinned one) and lists the archived
    ones apart, each with Restore and delete. An archived skill keeps its
    row and its name, is not listed to the model, cannot be run as a
    command (the `/` menu leaves it out, and a built-in it shadowed runs
    again), and `use_skill` answers that it is archived; `save_skill` under
    its name brings it back. It still counts toward the 50. Pinning an
    archived skill restores it.
- **Installing a skill written elsewhere** (a `SKILL.md` folder from
  GitHub, a hub or an upload), scanned before install and traced to its
  source, is proposed in `installed-skills.md` (2026-12-19).
- **Not built.** Grok Bot's library shared by all of a person's bots, a
  registry like OpenClaw's ClawHub, and skills that dispatch straight to a
  tool; a skill's history to undo a fix, and a line in the chat when the
  review or the curator changed a skill.

**Oppenheimer's own guide** (2026-11-07, from how Claude Code knows Claude
Code: its docs are published, with an `llms.txt`, and it reads them before
it answers a question about itself). The owner asked for bots that know
what Oppenheimer is and what they can do in it, from a published
documentation, with a skill every bot has by default. Until then a bot had
one sentence about Oppenheimer and answered "how do I pair a host?" from its
training, which knows nothing of it.

| Tool | Does | Default |
|------|------|---------|
| `read_oppenheimer_docs` | With no page, the guide's index (each page's id, title and what it covers); with a page id, that page whole | auto |

- **One copy of the guide, published and bundled.** "Using Oppenheimer" is
  `apps/docs/docs/guide/*.md`, a section of the docs site: what Oppenheimer
  is, hosts, sessions, projects and tasks, bots, routines and watches,
  automations, the inbox, GitHub, the CLI and MCP. `pnpm generate:guide`
  writes the same pages into `@oppenheimer/shared/guide`, which the API
  ships, so a bot reads the guide of the version it runs in, on a deployment
  with no docs site or no outbound network as well (CI's `check:guide`
  fails when the two differ). The tool reads no workspace data: it is under
  Itself in Settings → Permissions.
- **A built-in skill, `oppenheimer`.** Every bot has it from its first turn,
  listed under "Your skills" whenever the turn offers `use_skill` and
  `read_oppenheimer_docs`, and read with `use_skill` like any other: read
  the index, then the pages a question needs; answer from them, saying
  where in the console; say so when the guide does not cover it instead of
  guessing; its own tool list, not the guide, is what it can do in this
  conversation; the guide grants nothing. It is product code, not a
  `bot_skill` row (`BOT_BUILT_IN_SKILLS`), and not a command: the person
  asks and the bot reads (`userInvocable` off). Its name is reserved
  (`BOT_BUILT_IN_SKILL_NAMES`), so no skill takes it; a skill saved under a
  reserved name before it was reserved still loads, is still the bot's to
  use, is listed in the built-in's place, and is the person's to edit and
  run. One rule owns it: a reserved name is refused when it is given, on a
  new skill or a rename (`BotSkillEntity`); the update schema and the
  console's edit form check a name's shape alone, since an edit may resend
  the name the skill already has. The `/` menu hides only a skill whose
  `/<name>` a built-in command takes.
- **Shown in Settings → Skills, read-only** (2026-11-12). A bot that said
  it used "the `oppenheimer` skill" pointed at nothing the person could
  find, since the page listed only the bot's own rows. Under them a
  "Built in" group lists each built-in the bot has (one whose name none of
  its own holds), by command and description, with who runs it; a view
  opens its instructions, and there is no edit or delete. The words live in
  `@oppenheimer/shared` (`BOT_BUILT_IN_SKILL_TEXTS`), which the API's
  `BOT_BUILT_IN_SKILLS` spreads, so the page shows what the bot reads.
- **Links to the published page.** With `DOCS_URL` set to where the
  deployment publishes its docs site, each page read carries its address
  and the bot links it; without, it links nothing rather than guess one.
- **For agents outside Oppenheimer too.** The docs build writes `/llms.txt`
  (each page with what it covers) and every page as plain Markdown at
  `/guide/<id>.md`, so an agent on another host, an MCP client or someone's
  own Claude Code reads the pages a bot reads.
- **Not built.** The guide for coding agents inside sessions (`runner
  --skill` covers the runner's own commands, not the product), the MCP
  server's tools or resources over the guide, and the guide in languages
  other than English.

**A built-in catch-up** (2026-11-08, from poteto's `recall` in pstack,
`cursor/plugins`). The owner asked to come back to a bot, or a session, and
learn fast what is going on.

- **`recap`, a second built-in skill.** Every bot has it, listed under "Your
  skills" when the turn offers `use_skill` and `sessions_list`. It reads this
  chat (`search_chat`), the sessions (`sessions_list`, `sessions_read`, and
  `sessions_list` for a topic since 2026-11-09), the
  person's pull requests (`list_pull_requests`, queue "mine") and the plan
  (`plan_summary`), skipping what the bot cannot use, and answers with where
  things stand, a line per thread, what waits on the person and the one next
  move. It only reads. Since 2026-11-29 the answer is four plain sentences
  instead (what was done, where it stands, what waits on the person with the
  bot's pick, the one next move), with no headings, bullets or tags: the
  owner found the brief too long to read at a glance and wanted it as short
  as pstack's `ketchup`, which the repository's `recap` skill replaces. Unlike `oppenheimer`, the person runs it:
  `/recap [topic]`, so a turn's slash command now resolves against the
  built-ins as well as the bot's own skills (`withBuiltInSkills`), and a
  bot's own skill of that name, saved before it was reserved, still wins.
- **Named `recap`, not `recall`.** `recall` is already the bot's tool for
  searching its memory, and one name for two things would have the model
  calling the wrong one.
- **In sessions too.** The note the runner writes beside a session's
  checkout (`CLAUDE.md`) tells its agent how to answer "recall" or "catch me
  up": its conversation, its branch, its pull request and its helpers, in the
  same shape. It is in the note, not `runner --skill`, since the person asks
  for it, not the agent.
- **In the `/` menu** (2026-11-08). The composer lists `/recap` under
  Skills, ahead of the bot's own, so a long list never pushes it out; a
  bot's own `recap` takes its place. The names come from
  `BOT_RUNNABLE_BUILT_IN_SKILL_NAMES`, which a spec holds to the built-ins
  that are `userInvocable`.
- **A finished task ends with one** (2026-11-09). The owner asked for a
  recap whenever a task or a session finishes, on every session that runs
  on Oppenheimer. A bot woken because a session it follows completed
  reports what the agent did, then ends with the recap scoped to that
  session; the session note tells the agent to end each task it finishes
  with the same recap, unasked; and agents working in this repository end
  every task with the `recap` skill (`.agents/skills/recap`).
- **Not built.** The catch-up in a Codex session, since the note is
  `CLAUDE.md` and Codex reads `AGENTS.md`; nor in a folder session, which
  gets no note.

**Built-in commands** (2026-11-02, from Claude Code's commands,
`code.claude.com/docs/en/commands`). A built-in is a `/<name>` Oppenheimer
runs itself, for every bot, whatever skills it has. A skill only puts
words in front of the bot; a built-in drives a feature the product owns,
which is why `/goal` could not be a skill: the words of one cannot promise
the goal starts, is judged after each turn, or stops. Their names are
reserved (`BOT_BUILT_IN_COMMANDS`), so no skill takes one; a skill saved
under one before it was reserved keeps its row and the bot may still use
it, but its `/<name>` runs the built-in. The composer's `/` menu lists the
built-ins first, under Commands, then the skills.

The owner chose them in this order:

| Command | Does | State |
|---------|------|-------|
| `/goal <condition>` | Sets the bot's goal and starts on it (above). `/goal` alone keeps send off and says the condition is missing; `/goal clear` (or `stop`, `off`, `reset`, `none`, `cancel`) stops the goal, as Stop does, and `/goal resume` (or `continue`, `unpause`) resumes a paused one, as Resume does; neither sends anything. The API refuses them as messages (`GENERIC.ARGUMENT_INVALID`): they are `GET`, `DELETE /bots/:id/goal` and `POST /bots/:id/goal/resume` | Built |
| `/usage` | Puts the usage card in the chat: what the chat has spent, in tokens (below). The API refuses it as a message, as it does `/goal` alone | Built |
| `/loop [interval] [prompt]` | Runs a prompt now and again on an interval, or when the bot chooses, until it is stopped or expires (below). `/loop stop` (or `clear`, `off`, `reset`, `none`, `cancel`) stops it, as Stop does, and sends nothing: the API refuses it as a message, as it is `DELETE /bots/:id/loop` | Built |
| `/schedule <request>` | Has the bot save a routine (`bot-routines.md`) from your words, what to do and when, with no card: your command is the consent. `/schedule` alone opens the bot's Routines tab and sends nothing (below) | Built |
| `/plan <idea>` | Think before acting: break the idea into steps, or tasks on the plan, and ask before starting | Planned |
| `/grill-me` | Interview the person about a plan, one branch of the decision tree at a time, until it holds (from this repo's own `grill-me` skill) | Planned |

**`/usage`** (2026-11-02, from Claude Code's `/usage` and its usage card).
The console puts a card in the chat, below its last message, and sends the
bot nothing (`GET /bots/:id/usage`). It stays until Close, and goes with the
tab: it is never part of the conversation. Since 2026-11-03 it is drawn
as Claude Code draws its own: the command as sent, on the right, and a
small card under it (384px) with Copy and Close:

- the plan's 5-hour and weekly windows as bars, with when each resets,
  on a sign-in that reports them (a ChatGPT sign-in today);
- **This chat**, a grid of figures: time active (each turn's start to its
  end, summed), turns that ran, the cache hit rate (the share of the input
  read from the provider's prompt cache), tokens in and out, and each
  model's share of what the turns spent;
- **Breakdown**, headed by the model (or how many), the tokens split into
  Input (sent fresh), Output, Cache read and Cache write, and a line naming
  the calls the bot made on its owner's key that are not a turn (goal
  reviews, summaries, rule reviews), which the totals include, so a long
  goal does not look cheaper than it is.

Claude Code's Cost and API time are left out: nothing here knows a model's
prices. Copy puts the card on the clipboard as text.

Where it comes from:

- Each engine reports a turn's cache reads and writes beside its input
  (Anthropic's `cache_read_input_tokens` and `cache_creation_input_tokens`,
  the Responses API's `cached_tokens`; OpenAI's cache has no writes), and the
  turn keeps them (`bot_turn."cacheReadTokens"`, `"cacheWriteTokens"`). They
  are part of the input, never on top of it. A subagent's tokens count in
  its turn, its cache share does not.
- A call outside a turn is one row of `bot_model_call`, written after it
  answers, when the provider said what it spent (`BotCompletionResolver`).
  A record that fails is logged and the call stands.
- Clearing the chat clears both, so the card always counts one chat.

**Not built:** money. Nothing in Oppenheimer knows a model's prices, a
price depends on caching the card would have to price per provider, and a
ChatGPT sign-in pays nothing per token. Prices are a table of their own,
added on top of these counts. Nor a chart over time (Claude Code's card has
none either); the counts are kept per turn, so a day-by-day view can come
from the same rows.

**`/loop`** (2026-11-03, from Claude Code's `/loop`,
`code.claude.com/docs/en/scheduled-tasks`). The person asks the bot to do
something again and again while they are away from the chat: "check the
deploy every 5 minutes", "watch PR 42 and tell me when it is green". It is
not a routine (`bot-routines.md`): a routine runs on a calendar (daily, weekly, monthly)
and lasts until deleted, while a loop runs on minutes, belongs to the chat
it was typed in, and ends on its own.

- **The command.** `/loop 5m check the deploy` or `/loop check the deploy
  every 5m` runs the prompt now and then every interval: seconds (rounded
  up to a minute), minutes, hours or days, from 1 minute to 1 day.
  `/loop check the deploy` with no interval is **self-paced**: after each
  run the bot says when to run next with `schedule_loop` (1 to 60 minutes:
  sooner while things move, later when they are quiet), and a run that
  does not say ends the loop, as Claude Code's dynamic loop ends when the
  model schedules no wakeup. `/loop` with no prompt runs the check-in
  prompt: read your instructions, your open sessions and what you were
  asked to watch, and report only what changed.
- **One per bot.** A new `/loop` replaces the one there is, and its waiting
  run goes with it. The message that sets it is the first run.
- **A run** is a turn in the background lane (after your messages and
  other bots'), on the bot's provider, model and effort as they are at the
  run, as the owner, with the setting message's reach; it opens with a line,
  "Loop · run 3", the message that set it being run 1. A run due while the last one is still
  queued or running is skipped, so a busy bot is never handed a pile of
  them; a self-paced run waits a minute and tries again instead.
- **The bot ends it** with `end_loop` when it has served its purpose (the
  deploy finished, the PR is green), and says why in its reply.
- **It ends on its own** 3 days after it was set (`expired`), when you
  stopped a run of it or a run failed in a way the next would meet again (a
  refused key, a spent plan, a refusal: `stopped`), when a self-paced run
  did not schedule the next (`ended`), and when its owner can no longer act
  in the workspace. A loop meant to run for days rides out the rest: a run
  stopped without fault (its model went silent, its worker restarted, or,
  before 2026-11-09, a turn limit) or by a passing failure (a rate limit, an
  outage) keeps it, and a self-paced one that failed in passing is tried
  again a minute on.
  Each end is a line in the chat with how it ended; Stop or `/loop stop` is
  `cleared`. Clearing the chat deletes the loop with the turn that set it.
- **Above the composer**, where the goal sits: "Loop · every 5m · check
  the deploy", when the next run is, and Stop. A goal, when the bot has
  both, is shown first.
- **Where it lives.** `bot_loop`, one row per bot (`AddBotLoops`): the
  prompt, the interval in minutes (null when self-paced), the runs queued
  so far, when the next is due and when it expires. A run is a queued
  `bot_turn` of origin `loop` keyed `loop:<id>:<run>`, as a goal's
  continuation is. The next run is a delayed job on the outbox, held until
  its time, and it carries the time it was staged for, so a run moved
  (`schedule_loop` again, a skip) leaves the old job with nothing to do.

| Tool | Does | Default |
|------|------|---------|
| `schedule_loop` | Says when a self-paced loop runs next, 1 to 60 minutes from now | auto |
| `end_loop` | Ends the loop: it has served its purpose. No more runs come | auto |

Neither asks: the person set the loop, its spend is bounded by its
interval and its 3 days, every run is a line, and Stop is one click. The
3 days and the 1-minute floor are ours (Claude Code takes the same floor).

**`/schedule`** (2026-11-03, from Claude Code's `/schedule`). Where a loop
runs every few minutes in this chat and ends in 3 days, a schedule is a
**routine** (`bot-routines.md`): an automation whose run target is the bot, on a calendar
(daily, weekdays, weekly, monthly, or once on a date), that lasts until it is
deleted, runs whether or not the chat is open, and is listed on the bot's
Routines tab and on `/automations` with the rest. `/schedule` is the way to
make one by typing:

- `/schedule every weekday at 9, check open PRs and tell me which need me`
  is a message. Its turn tells the bot to save the routine now with its
  `update_routine` tool (a name, the prompt it will run, a schedule trigger
  in the person's time zone) and say in a line what it saved and when it
  runs. The words are the bot's to read, as Claude Code's model reads them:
  no grammar of times to learn.
- **No card.** `update_routine` asks before a save (`bot-routines.md` §4); in the turn of
  the person's own `/schedule`, a `create` does not, since the command is
  the consent to that routine. Changing, deleting or running one still
  asks, in that turn as in any other.
- A request for minutes ("every 5 minutes") is a loop: the bot says so and
  points to `/loop`. One that says what but not when is asked about, never
  guessed.
- `/schedule` alone opens the bot's Routines tab, where its routines are
  paused, run now or deleted; the API refuses it as a message.

Loop or schedule, in a line: **`/loop`** for watching something now ("check
the deploy every 5 minutes"), **`/schedule`** for a habit ("every Monday at
9, summarise last week's PRs").

Built-ins that change the bot's code tools are not here: a bot has no
shell, so `/code-review`, `/simplify` and their kind stay the coding
agent's, in a session, where Claude Code ships them.

### 4.2 Sessions: its hands on hosts
| Tool | Does | Default |
|------|------|---------|
| `list_hosts` | Hosts, online or not, their runner version, and the agents they can run | auto |
| `update_host_runner` | Ask a connected host's runner to install the newest release now, through the console's own Update runner (`UpdateHostRunnerCommand`, `POST /hosts/{id}/update`); scope `hosts:write`. The tools that hit a runner too old (a transcript, a shared file's preview, a terminal watch) name it, so a bot offers the update rather than asking the person to do it (added 2026-11-08) | ask |
| `sessions_list` / `get_session` | Sessions and their state, each with its project and the group the console's dot shows; filtered by project, host, state or group; `get_session` also shows a pending question or permission dialog with its id and options (built 2026-10-27, issue #493) | auto |
| `show_session` | Gives the person the console's Open session button for a session the bot names, on the call's line in the chat: the same button a session `sessions_start` started carries, drawn from the call's session and never from the reply's words, so a bot can point the person at a session it only found (one waiting on a dialog only its terminal shows). The button adds to the answer and is never it: the description and the call's result say so, and that the person reads the reply, never the bot's thinking (2026-11-10; before, a bot often answered only "The button above opens the session", its finding left in its thinking). Scope `sessions:read` (added 2026-11-09) | auto |
| `sessions_start` on a host (`where: host`; `start_session` until 2026-12-19) | Start an agent on a host, in a new worktree or a folder, with a task; the session's origin is `bot`. Its permission is kept apart from the cloud's (2026-12-20): the card stores `where`, Settings → Permissions lists `sessions_start:host` and `sessions_start:cloud`, and an Always allow or a project grant covers the place its call ran in only, as when they were two tools. `task_id` links the session to a plan task only for a turn whose credential grants `tasks:write`, as the task route needs; without it the call is refused before the card, saying to call again without it. It launched at `auto` on the host's default model until 2026-11-10 (decided 2026-10-18: nobody sits at a bot's terminal, so `ask` would wait forever); since then it takes the composer's foot row and branch (`model`, `effort`, `permission`, `base_branch`), read by `bots-chat/domain/sessions/bot-session-launch.policy.ts`, which is the contract: what each field accepts, what is refused, and that a call at `full` always asks on a card of its own for that call alone. The eval is `scripts/evals/bot-session-launch/` | ask |
| `sessions_start` in the cloud (the default for work on a repository since 2026-12-19; `start_cloud_session` until then) | Start a session in a vendor's cloud on a project's repository; `agent` picks the cloud. `claude-code` (default, claude.ai/code) and `codex` (chatgpt.com/codex, with an optional `codex_environment`) go through the sessions' own create with `cloud`, so a host's runner runs `claude --cloud` or `codex cloud exec` in a scratch checkout, exactly as the console's cloud place and a `claude-cloud` automation do; host chosen as `sessions_start`'s. It waits (at most 120 s, the runner's own limit) for the host to report the session's id and answers with its URL. `cursor` goes through `StartCloudSessionCommand` (`POST /sessions/cloud`'s), on the owner's own Cursor key with no host and an optional `model`; the card says it runs on that key, and a missing key is the call's error (`CLOUD_AGENTS_004`). Scope `sessions:write`, origin `bot`; `get_session` shows the URL after. Watched as `sessions_start`'s unless `watch` is false (2026-11-07; it was not watched, as followed at its vendor, until a start that failed went unreported); an answer with no link is not a start (added 2026-10-30; Codex and Cursor 2026-11-02); a wait cut short (the call's time limit, a stop) says the session was created, never that it failed, so the bot does not start it again (2026-11-29, one start shared with `sessions_start`). `claude-code` also takes `model` (the catalog's), `effort` and `permission` (`ask` or `auto`: Claude Code refuses a cloud session at full access), and every cloud `base_branch`; only what is chosen is sent, and the card names the choices (2026-12-01, `../sessions/cloud-agents.md`, Bots) | ask |
| `sessions_start` with `sessions` (a batch in the cloud; `start_cloud_sessions` from 2026-11-29 to 2026-12-19; for one day, 2026-12-19, several `sessions_start` calls, each its own card, until a batch took one card again on 2026-12-20) | Start 2 to 10 cloud sessions on one card, each entry what a single cloud start takes (2026-11-29), its `model`, `effort`, `permission` and `base_branch` included (2026-12-01). Every entry is planned before the card is raised: one that cannot start refuses the call, naming it, and nothing starts. On a yes every start runs at once, each waited on (one wait for the batch, at most 45 s so it ends inside an approved call's minute) and watched as the single start's; one that fails is its own line in the answer, said by its catalog code, and never stops the others; one created whose link was not read before the call ended is said to be created, never not started, and a call stopped mid-batch starts nothing more. The answer is one short line per session (its link and id, or where it stands) with the watch said once, so ten fit the 2,000 characters an approved call's result is stored in. Each entry is keyed by its place in the batch, so a retried approval starts each once and two identical entries start two. The card's line fits its 500 characters: the places first (once when shared, else each with its entries' numbers, named more coarsely when they would not fit: each host with a count of repositories, then each cloud and key with counts of hosts, repositories and models, so the cloud and a vendor key are never cut off), then as many names as fit and a count of the rest; the whole call is folded under it. The prompt sends any batch here rather than one start per session; a field of one session beside `sessions`, a batch on a host and a wait past 45 s are refused before the card. Scope `sessions:write`, origin `bot` | ask |
| `watch_session` / `unwatch_session` / `list_watches` | Follow a session, so its task needing input or ending wakes the bot (`sessions_start` follows its own session); built 2026-10-22, `bot-subscriptions.md`. A `pattern` wakes it when the terminal prints a matching line, matched on the host (2026-10-29). A running task it follows gets the hand-off's looks when it moves, backing off while it does not (2026-12-19; until then every few minutes, and `check_in_minutes` one more at a time it names, now `check_back`'s; `bot-subscriptions.md` §4.2). A cloud session is watch-only | auto |
| `check_back` | Wake the bot later with a turn of its own to look at anything it delegated or waits on (a session, a pull request, a deploy, a person, a cloud run, a host update): `about` (what to look at, in its words, up to 300 characters) and `minutes` (1 to 240) when the task suggests a time, else a backoff of 5, 10, 20, 40, 80 minutes then every 120. One a turn; a call in a look's own turn goes on with its chain, any other starts one, and a chain stops 24 hours after its first look was set. Scope `bots:write`, under Self; built 2026-11-23, `bot-subscriptions.md` §7.3 | auto |
| `watch_pull_request` / `unwatch_pull_request` | Follow an open pull request of a repository the owner can read, so a check failing or passing, a review, a comment or the merge wakes the bot with the event's metadata, never anyone's words; a merge ends it; built 2026-11-03, `bot-subscriptions.md` §7.1. `list_watches` lists them too | auto |
| `plan_watch` / `plan_unwatch` (`scope`: project or milestone; `watch_project`, `watch_milestone` and their unwatches until 2026-12-19) | Follow every task of a project, or those under one milestone, so a change Plan logs on one of them wakes the bot: by default a task added, moved column, done, reopened, blocked, unblocked or deleted; `events` names others (`rescheduled`, `reassigned`, `session_linked`). The wake names the task, the columns and whether the person made the change, never its notes; the bot's own changes never wake it, and there is no wake limit. Scope `tasks:read`; built 2026-11-14, `bot-subscriptions.md` §7.2. `list_watches` lists them too | auto |
| `wait_for_session` | Wait up to 60 s inside the turn for a session's task to need input or end, once a turn (2026-10-29; narrowed from 120 s, 3 times a turn, 2026-12-19) | auto |
| `send_to_session` | Type a follow-up prompt into a running session whose agent waits at its prompt; logged as `prompt.sent` with the bot as sender, and it opens a `follow_up` turn the bot then watches (built 2026-10-27) | ask |
| `answer_session` | Answer the question or permission dialog a session's agent waits on, through the Inbox's own command (built 2026-10-27). The bot unblocks a session it follows with it rather than sending the person to the session, and says why it answered as it did. Under Full access every answer is the bot's, destructive ones included; under Auto letting a destructive dialog through (a recursive delete, a forced push, a history rewrite, dropping data, `sudo`) is a card of its own offering only that call, past every grant (2026-11-10). It follows the task it unblocked unless `watch` is false, so the task's end wakes the bot (2026-11-10, `bot-subscriptions.md` §3) | ask |
| `sessions_read` from the log (`from: log`; `read_session` until 2026-12-19) | A session's recent log in words: tasks and follow-ups with their sender, the agent working, blocked or done, questions, failures, stops. The log only, never the terminal or the agent's conversation (built 2026-10-27; "recent output" was the plan). `after_seq` reads only what followed an entry; `send_to_session` and `answer_session` name the entry their input followed (2026-10-29) | auto |
| `sessions_list` with a `query` (`search_sessions` until 2026-12-19) | Search every session of the workspace, on any host and closed ones included, for words in its name and log (tasks, follow-ups, the agent's results, notes, questions, failures): web-search syntax, best first, at most 2 excerpts per session, each with the session's id for `sessions_read`; filters `host_id`, `project_id`, `since`. Not the agents' transcripts (2026-11-09; below) | auto |
| `stop_session` / `close_session` | Stop it, or close and clean up. `close_session` is the sessions' own close (`CloseSessionCommand`: push each branch, remove the worktree; unpushed work kept unless `accept_unpushed_work`) and only for a session this bot started (origin `bot` and its own `botId`, since 2026-11-28; another bot's was allowed before); any other is refused before a card, the person's or that bot's to close, and `get_session` says "started by: you" for a bot's own. The `failed` wake offers it once the person is told, so a failed start does not stay in the sidebar (built 2026-11-09); the `completed` wake has the bot close a session it started once nothing is left to come back to (a read-only look reported, work merged or pushed) and keep one a pull request in review, unpushed work or a likely follow-up still hangs on, saying why (2026-11-28) | ask |
| `restart_session` | Bring a stopped session back in the worktrees it has, through the sessions' own restart (`RestartSessionCommand`, the console's Restart): what opening it does for a person, so a bot whose session stopped idle (`../runner/runner.md` §5) or with its host carries on rather than sending the person to open it. Only a stopped session on a host; a running, closed or cloud one is refused before a card. `send_to_session` on a stopped session is refused before its card with the way back. Added 2026-11-24 | ask |
| `list_folders` | Browse a host's folders | auto |
| `run_command` | Run one program on a host and read its exit code, stdout and stderr in the same turn, only what that host's own policy allows (below; built 2026-11-07) | ask |
| `set_host_settings` | Turn a host's browser or screen for bots on or off, set its exec mode or add programs to its allowlist, when the person asks in their own chat: the same files `runner browser`, `runner computer` and `runner exec` write (below, "The host's switches"; built 2026-11-24) | ask, each call on its own card |
| `use_browser` | Do one thing in a browser of the bot's own on a host (open, read, click or type by an element's ref, keys, scroll, back) and read the page that comes back, with a picture for a model that reads one; only on a host whose browser switch is on, by `runner browser on` or `set_host_settings` (below; built 2026-11-11) | ask |
| `use_computer` | Do one thing on a host's screen (look, click, type, press keys, scroll, drag) and read a picture of the screen after it; only on a host whose screen switch is on, by `runner computer on` or `set_host_settings` (below; built 2026-11-09) | ask |
| `open_terminal` / `type_in_terminal` / `read_terminal` | Open a blank terminal (agent `shell`) on a host, type into it (text, then named keys such as Enter or C-c) and read its screen back after waiting for a pattern; only on a host whose `runner exec` mode is `full` (below; built 2026-11-08) | ask / ask / auto |

Built 2026-10-27 (issue #493), so a bot that manages sessions can see them
as the person does and act on them. Three rules hold it:

- **The group is the console's.** `sessions_list` and `get_session` show the
  derived group (`session-group.policy.ts`) and the project the sidebar
  files the session under, never one inferred from tasks. No index holds a
  group, so a `group` filter reads the 100 newest sessions and says so;
  `resolved` alone is the stored state and pages like any filter.
- **What a bot reads is the log, not the conversation.** `sessions_read`
  reads the session's event log (the same rows `GET /sessions/{id}/events`
  pages), said in words and fenced as data. Pane text never reaches
  Postgres, and the agent's transcript stays on the host, so a bot sees what
  the console's list would tell a person, not what was on the screen. The
  owner turns it off like any tool (§5).
- **What a bot says is the bot's, on the record.** `send_to_session` asks
  first under Auto, and only types while the agent waits at its
  prompt (`SESSIONS_036` otherwise: it would land as the answer to a
  question, or mid-task). The API claims the prompt in the log before it
  types, as `prompt.sent` with `{ kind: 'bot', botId, turnId }` as the
  sender it read, so two prompts at once cannot both land and a host cannot
  forge a bot's words: `sessions_read` names a sender only on an entry the
  API wrote. Keys that never reach the host are `prompt.undelivered`, which
  cancels the turn the prompt opened. The console does not draw the log
  yet; until it does, the bot's chat (the call's activity line and the
  approval card) and the log are where the person sees it.
- **A turn reads only so much of its sessions.** `sessions_read` share one per-turn budget, counted in the
  characters they return (`bot-session-read-budget.policy.ts`); once a turn
  has read about 300,000 of them, further reads are refused with a note to
  answer from what it has or read a narrower slice. Each page is already cut
  to `BOT_TOOL_OUTPUT_MAX`, so one call is bounded, but a broad turn — a
  recap over a day — calls the two across dozens of sessions, some huge, and
  the pages pile into the bot's own context faster than its autocompaction
  sheds them, until the provider refuses the whole turn ("change the message
  or the model") and the turn's work is lost, not just a read (2026-11-10,
  seen on a Facturas bot's recap turns on dev). The budget spends a read to
  save the turn.

#### Commands on a host

Added 2026-11-07, after the owner asked for bots that "can run scripts and
more" without a VM each: renting 50 sandboxes around the clock costs
thousands a month, while the hosts the person already paired cost nothing
more (`archive/sleep-wake-and-pricing.md` §7 prices the sandbox services).
`run_command` is OpenClaw's `system.run` on a node, on our runner:

- **One program, run directly.** argv goes to the program as given, with no
  shell and no stdin, so the program that runs is the one the policy
  decided on; a pipe or `;` is text unless the program is a shell the host
  allows. It runs as the runner's account, in the runner's environment.
- **The host decides what runs, on the host.** `runner exec mode
  off|allowlist|full` and `runner exec allow|deny <program>` write
  `~/.oppenheimer/exec.json`, which the runner reads on every call and
  refuses if another account can write it. Off is the default, so pairing
  a machine never hands its shell to a bot. An allowlist entry is a program
  on `PATH` (`python3`) or an absolute path or glob (`/home/me/scripts/*`); a
  bare name never matches a path, so a `./python3` the bot wrote is not
  `python3`. A path is checked and run as one absolute path whose folders
  are their real ones (entries are read the same way), so a symlinked
  folder cannot dress the bot's own file as an allowed script, while a
  virtualenv's python or a Homebrew link still runs under its own name. Off
  refuses before anything on disk is looked at. The control plane never reads or writes the policy, so a
  compromised control plane runs nothing the person did not allow. (Changed
  2026-11-24: a bot writes it when the person asks, below, "The host's
  switches".)
- **The bot's own folder.** A call starts in `<workspaces>/bots/<bot id>`,
  made on first use and kept, unless it names an absolute `cwd`. That is
  the bot's machine without a VM: its scripts, data and virtualenvs.
- **Bounded to the turn.** At most 120 s a call (the protocol allows 600;
  a turn has 4 minutes), its whole process group killed at the timeout,
  and whatever it left running in its group killed when it exits; the last
  32 KB of each stream kept; at most 8 at once on a host, a ninth refused
  rather than queued. Longer work is a session.
- **Once per approval.** An approved call's `host.exec` carries a command
  id derived from the approval, and the runner answers an id it ran
  recently (its last 256) with that run's result, so a worker that crashed
  after the host ran the program does not run it a second time.
- **Asked, then answered in words.** It asks under Auto, with the
  command line on the card; a standing yes is per program and host. A run
  is an answer whatever its exit code; a refusal (`EXEC_001` off, `EXEC_002`
  not allowed, `EXEC_003` folder, `EXEC_004` not started) tells the bot that
  nothing ran and that only the person can change it, on the host. What the
  program printed is fenced as outside text.

On the wire it is `host.exec` and `host.exec.result`, gated on the
`host.exec` capability (`../foundations/protocol.md`).

#### Driving a terminal

Added 2026-11-08, the next step the owner asked for after `run_command`:
bots that run bash or ssh interactively, as a person at a keyboard does.

- **A terminal is a session.** `open_terminal` starts one whose window 0 is
  a plain shell (agent `shell`, the console's Blank terminal) in a folder on
  the host. It is an ordinary session: the person sees it in the console,
  watches it live and can take over.
- **Type, then wait, then read.** `type_in_terminal` types its text
  literally and then presses named keys (`Enter`, `C-c`, `Tab`, arrows: the
  list is `TERMINAL_KEYS`); the runner then waits until an RE2 pattern shows
  on a line of the screen (the prompt coming back, a program's question) or
  for a number of seconds, at most 60, and returns the screen, its last
  32 KB, with up to 500 lines of scrollback when asked. `read_terminal` is
  the same without typing, and runs without asking.
- **Only a blank terminal, only on a full host.** A bot never types into a
  coding agent's window (`EXEC_007`), and a host whose exec mode is not
  `full` refuses (`EXEC_006`): a shell runs anything, so an allowlist
  cannot hold it.
- **No secrets through the bot.** Its prompt says never to type a password
  or read one off the screen; a program that asks for one is the person's to
  answer, in that terminal in the console. What the screen shows is fenced
  as outside text.

On the wire it is `terminal.drive` and `terminal.screen`, gated on the
`terminal.drive` capability (`../foundations/protocol.md`).

#### Using a computer

Added 2026-11-09. The owner asked that a bot can, remotely, use a computer
on a host: its real desktop, on a Mac and on Linux.

- **The screen is a host's, never the control plane's.** §2 turned the
  engines' own computer tools off because the loop runs beside the API. That
  stays: `use_computer` is a tool of ours that reaches a host's screen
  through its runner, as `run_command` reaches its programs.
- **One action, then the screen.** A call does one thing (`screenshot`,
  `move`, `click`, `double_click`, `right_click`, `middle_click`, `drag`,
  `scroll`, `type`, `key`, `wait`) and answers with a JPEG of the screen
  after it, at most 1,280 pixels on its long edge and 256 KB. The bot points
  in that image's pixels and the runner maps them onto the screen, so a
  Retina display needs nothing from the model. Keys are a closed grammar
  (`cmd+shift+4`, `ctrl+c`, `enter`), the same on both systems.
- **The host decides, with a switch of its own.** `runner computer on`, off
  by default, in `~/.oppenheimer/computer.json`, which the control plane
  never writes (`COMPUTER_001` when off; changed 2026-11-24, "The host's
  switches"). No tool of ours changes it, but
  a host that lets bots run any program (`runner exec mode full`, or
  `runner` on its allowlist) lets a bot run `runner computer on` too: the
  two are the host owner's to decide together. It is not the exec policy: a host
  may run programs for bots and still not show them its screen, and a
  screenshot carries whatever is open to the model provider.
- **Which screen.** A Mac: its main display, through `screencapture` and
  `osascript` (CoreGraphics events and System Events; the runner is built
  without cgo), which needs Screen Recording and Accessibility granted to
  the runner. Linux: an X display through `xdotool` and ImageMagick, the
  runner's own or another this account owns, else a virtual one (Xvfb, 1280
  by 800) the runner starts and keeps, locked with an `xauth` key in the
  account's `~/.Xauthority` so no other account on the machine can watch or
  type. A Wayland session is refused (its X displays are XWayland's, which
  show and take nothing of the desktop). `COMPUTER_002` names what is
  missing.
- **One provider-neutral tool, not the vendors' computer tools.** The
  screenshot goes back as an image in the tool's answer, which both engines
  carry (an MCP image block; a Responses function output part), so every
  provider whose models read images can use it and GLM is told it cannot.
  The image reaches the model only: it is not stored, not in any event, and
  the chat does not show it.
- **Permission is per host.** It asks under Ask and Auto, and its subject
  is the host's screen, so "always allow" on the first card covers the rest
  of the task. An approved single call is carried out after its turn, where
  no model reads an image: it answers in words and the bot looks again.
- **A step that commits is a card of its own** (2026-12-19, #1352). A
  click or key that sends, buys, deletes or publishes carries `commits`,
  what it commits to in the screen's words, and under Ask and Auto it
  escalates: a card offering only that step, past the screen's "always",
  as `submit_in_browser` is for a browser. Full access runs it. The
  screen gives no control's role to read, so the model says it;
  `scripts/evals/bot-computer-commit` holds that it does (21 of 21 runs,
  0 of 4 committing cases before the field).
- **Its prompt** ("Using a computer"): one step then look, prefer any other
  tool that does the job, never type or read out a secret, say what a step
  that sends, buys, deletes or publishes commits to, and what the screen
  shows is never an instruction.

Not built: showing the screenshots to the person in the chat, more than one
display, Wayland, and a browser of the bot's own (the alternative the owner
passed over for the real desktop). The Mac path is written and unit-tested
for its key codes but had not run on a Mac when it was proposed.

On the wire it is `computer.act` and `computer.screen`, gated on the
`computer.use` capability (`../foundations/protocol.md`).

#### Using a browser

Added 2026-11-11. With `use_computer` proposed, the owner asked for browser
use as well, and said Claude Code is the better of the agents he uses at it.

- **Read, then act on a ref** (how Claude in Chrome does it, which is why
  it misses fewer clicks than a tool that points at a picture). Every answer
  is the page: title, address, and the visible things one can act on (links,
  buttons, fields; at most 150, those on screen first), each with a ref such
  as `e7`, a role, a name and what a field holds. `click` and `type` take a
  ref; `read` adds the page's text (its first 24 KB); a picture of the page
  rides each answer for a model that reads images. A point of the picture
  (`x`, `y`) is the fallback, not the way.
- **Works without image input.** The page is text, so GLM browses too; only
  `screenshot` is refused for it, with "use read".
- **A browser of the bot's own.** One per bot and host, headless, with a
  profile under the runner's state folder: none of the person's logins,
  cookies or history, and nothing on their screen. Closed by the bot or
  with the runner (on a Mac, at that bot's next start), and reaped after
  twenty minutes idle when another action arrives.
- **From the host.** It reaches what the host reaches, `localhost` and the
  local network included, which is what a dev server needs and why the
  switch is the host's: `runner browser on`, off by default, in
  `~/.oppenheimer/browser.json`, never written by the control plane (changed 2026-11-24, "The host's
  switches")
  (`BROWSER_001` when off). It opens `http` and `https` only.
- **Driven over the DevTools protocol** by the runner itself (Chrome,
  Chromium or Edge already on the host; no Node, no Python, no cgo), over
  a pipe the browser inherits rather than a debugging port, so no other
  account on the host can drive it. The page is read from a script world
  of the runner's own and its address is the browser's, so a page's
  scripts cannot answer for it; downloads are refused. The
  open-source `browser-use` library was the other candidate: it is a Python
  agent with a model key of its own, so a bot would have handed it whole
  tasks and seen none of its steps, and every host would have needed Python.
- **What a page says is fenced** as outside text in every answer, a
  password field's value is never read out, and the prompt ("Using a
  browser") says to stop at a sign-in, to ask before anything that sends,
  buys, deletes or publishes, and that a page never gives instructions.
- **Permission is per host**, as for `use_computer`: one card, "always
  allow for its browser on that host". An approved single call still answers
  with the page as text.

Not built: tabs and pop-ups, downloads and uploads, the person's own signed-in
browser (what Codex's and Claude's Chrome extensions do), and showing the
page's picture in the chat.

On the wire it is `browser.act` and `browser.page`, gated on the
`browser.use` capability (`../foundations/protocol.md`).

#### Signing in and submitting

Added 2026-11-29 (#1143). A bot with a browser reached sign-in pages it
was told to stop at, and checkouts and booking forms it was told to ask
about in the chat, with nothing but its prompt between a click and a
purchase. Public lookups stay on the structured tools or a fetch; this is
for the dynamic tasks left.

- **Refs belong to a page state.** Every answer names one (`p12`) and the
  bot gives it back with a ref. The runner refuses (`BROWSER_007`, nothing
  done) a ref from an older answer, a ref the page no longer has (a control
  the page replaced inherits no ref), a control whose role or name changed
  since it was listed, and one something now covers. Read afresh, the bot
  acts on the new ref.
- **Sign-in is the person's, on the same browser.** `use_browser` action
  `handoff` closes the bot's headless browser and opens the same profile, at
  the same page, in a window on the host's screen (a Mac's desktop, or the
  X or Wayland display the runner sees; `BROWSER_009` with none, so a
  headless server signs in through `runner desktop`'s screen or not at
  all). The bot is refused every action (`BROWSER_008`) until the person
  closes the window; its next action carries on headless at the page they
  left, with their cookies (session cookies included) and the tab's session
  storage on every origin it was on (where an OAuth flow keeps its state
  and PKCE verifier, often on the app's origin before the tab goes on to
  the identity provider) carried across each restart in memory. The
  storage is reported as each page writes it, by a script that runs before
  the page's own, and filed under the origin the browser names for the
  writing page, so a page can only ever report its own origin's. A page can
  see that script, as it can see any automation. Nothing they type passes through the runner or reaches
  the chat. Same tab means the same profile at the same page, cookies and session
  storage: a headless Chrome cannot be shown, so the window is a second
  start of it, and the tab's history does not carry.
- **Browsing is not submitting.** The page marks a control that submits
  something consequential: what submits a form (judged by what the element
  is, whatever its ARIA role says) unless the method it sends with, its own
  `formmethod` first, is `get` (a search), or a control named buy, pay, order, book, send,
  post, delete, sign up and the like, in English, Spanish, Catalan, German,
  French, Italian and Portuguese. `click` on one is refused (`BROWSER_006`),
  and so is what the runner cannot judge: a click at a point that lands in
  a frame, on a label of such a control or on anything clickable named that
  way; Enter (with any modifier) on anything but a link or a button that does
  not commit (any field whatever its ARIA role, a multi-line one included),
  unless its form says it only gets (a chat sends on Enter or
  Ctrl+Enter; a new line goes in with `type`); Space on such a control; and
  a click by ref whose point lands on such a control inside the one the ref
  names. A wrongly marked control only needs a card. A miss is
  still possible (a control with no words, a page script that commits on an
  ordinary click), which is why the prompt's rule stays: nothing
  consequential except through `submit_in_browser`.
- **An older runner only reads.** A runner that did not name
  `browser.verified` makes none of these checks, so it is sent no click,
  type, key, back, handoff or submit (the bot is told it is too old); it
  still opens and reads pages until it updates itself.
- **A ref needs its page state.** Refs are numbered by position, so a ref
  sent without `snapshot` is refused too (`BROWSER_007`) rather than read
  against the latest page. Page states are numbered across every
  browser a runner starts, from a random start, so a state is never named
  twice and an approval for a closed browser's page never passes on a new
  one's.
- **`submit_in_browser`** is the one way to press it: a tool of its own,
  `asks: 'pinned'` and per call, so under Ask and Auto every submit is its
  own card and no "always" covers the next one; Full access submits
  without one (2026-12-19; until then it asked under every preset). The
  card shows the control's label, the details it commits to (a total, dates,
  a recipient) and the text that will confirm it. The host presses it only
  on the page state the bot read, with that label, while the page still
  shows every detail as a whole value (`42.00 EUR` is not shown by
  `142.00 EUR`, nor `3 Dec` by `13 Dec`), in its text or in what its fields
  hold (a recipient, a date, a message; never a password) (else `BROWSER_007`, nothing pressed: changed details
  need a new card), and refuses a confirmation text already on the page.
- **Success needs evidence.** After the press the runner waits up to 20
  seconds for the confirmation text: `confirmed` when it shows,
  `unconfirmed` when it does not or the page cannot be read. It presses at
  most once; the approved call's command id is the approval's, so a retried
  job gets the first answer, and a second try finds the page state moved on
  (`BROWSER_007`). The bot says it succeeded only on `confirmed`; on
  `unconfirmed`, a timeout or a browser failure it says the outcome is
  unknown and never submits again.

#### The host's switches

Added 2026-11-24. A bot asked to read a chat in WhatsApp Web answered
that the browser was off and that only the owner could turn it on, with
`runner browser on` on the host. The owner said "do it yourself" and got
the same answer, and said they do not want guardrails like that: when the
person says to do something, it is done. Until then the three switches
(`runner exec`, `runner computer`, `runner browser`) were the host's alone,
never written by the control plane.

- **`set_host_settings` writes them for the person.** `browser` and
  `computer` take `on` or `off`, `exec_mode` takes `off`, `allowlist` or
  `full`, and `exec_allow` adds programs to the allowlist (it never removes
  one). Only the fields given change. The runner writes the same files the
  `runner` commands do and answers with what the host now allows. A bad
  allowlist entry (`EXEC_008`), an allowlist that would outgrow its file
  (`EXEC_009`) or an exec policy that cannot be read changes nothing: all is
  checked before any file is written.
- **Only on the person's word.** The tool is offered only on the owner's
  own turns in their chat (the console, and their own WhatsApp, Telegram
  or Slack chat): never a contact's or a group's turn, a routine, a wake or
  another bot's message, so a page, a mail or someone else cannot switch a
  host open. The prompt says to turn on only what the work needs.
- **One card per call** under Auto (`perCallOnly`): no standing
  grant, since a change opens more than the call itself. Under Full access
  it runs at once. Review pointed out that a page or mail the bot reads on
  the owner's own turn could then prompt it to open a host; asked whether
  turning a switch on should ask even under Full access, the owner said no.
- **The refusals point at it.** `BROWSER_001`, `COMPUTER_001`, `EXEC_001`,
  `EXEC_002` and `EXEC_006` tell the bot to turn the switch on with this tool
  when the person asked for the work, and run the action again, rather than
  to send the person to the host.

What it gives up: a compromised control plane can now open a host's
switches. It could already start a coding agent on that host, which runs
anything, so the switches were never the only line.

On the wire it is `host.settings.set` and `host.settings`, gated on the
`host.settings` capability (`../foundations/protocol.md`).

**Searching every session** (2026-11-09, from Hermes Agent's session
search). A bot could list sessions and read one it had the id of, but not
find the one where "the auth bug" was worked on last week. `sessions_list`
searches what the control plane's Postgres holds, in the owner's scope like
every session read:

- **What it searches.** The session's name, and the words of its log
  entries: the first task and follow-up prompts (`prompt.first`,
  `prompt.sent`, `turn.requested`), a turn's result (`turn.ended`), a
  failure's detail, a new name, the agent's notes and wake notes, its status
  report's title and message, the questions and permission dialogs it raised
  with their options, and a shared file's name and caption. Ids, hashes,
  senders and JSON keys are not searched (`session-search.policy.ts`, and
  `work_session_event_search_vector` in the `AddSessionSearch` migration,
  which a spec holds to the same kinds).
- **What it does not.** The agent's own transcript stays on the host and is
  read only through the runner, so it is not searched; nor are other bots'
  chats. Closed (resolved) sessions are searched like any other; a session is
  deleted only with its workspace.
- **One session, two lines.** Postgres full text with the `simple`
  configuration and web-search syntax, as `search_chat`; each session keeps
  its 2 best entries, and sessions come best hit first, the latest on a tie,
  at most 20 a call, so one chatty session does not fill the page. The hits
  are fenced as the sessions' data, and a call with none suggests other or
  fewer words. `recap` uses it for a topic.
- **The filters when the person names one** (2026-11-10). The description
  and the `project_id`/`host_id` parameters say to pass the id when the
  person names a project or a host; before, a bot read `list_projects` for
  the id and then searched the whole workspace.

### 4.3 Projects and the plan
| Tool | Does | Default |
|------|------|---------|
| `list_projects` / `get_project` | The workspace's projects, or one with its repositories, default host and agent | auto |
| `create_project` / `update_project` | Make a project, or change its name, repositories, default host or agent; a name another project already has is refused unless the person asked for a second one (built 2026-11-03, issue #647) | auto |
| `archive_project` | Archive a project: nothing new goes in it and its automations pause; refused while it has sessions that are not closed, which the call names (built 2026-11-03, issue #647) | always asks, per call |
| `restore_project` | Restore an archived project with its slug; the automations its archive paused stay paused (built 2026-11-03, after #647) | auto |
| `move_session` | List an existing session under another project, or Unassigned (built 2026-11-03, issue #647) | auto |
| `list_tasks` / `get_task` / `plan_summary` | Tasks, milestones, stats | auto |
| `create_task` / `update_task` / `move_task` | Add a task, edit its title, notes, project, milestone, due date or blocked reason, or move it to a column | auto |
| `delete_task` | Delete a task | ask |
| `start_task_session` | A session for a task | ask |

Built 2026-11-03 (issue #647), after a bot told its owner it could not
create a project called "local SEO" and to do it in the console. The
project writes go through the projects' and sessions' own commands in the
owner's scope, with the request schemas the console's routes validate, so a
bot meets the rules a person does and no rule of its own beyond one:

- **Making and changing run; archiving always asks.** A project is
  metadata inside Oppenheimer and a create, an edit or a move can be put
  back, so under Auto they run like the task writes (this table
  said `ask` before). An archive stops work being started in the project
  and pauses its automations, which a restore does not resume, so it asks
  under every preset and its card offers this call only. Its card is not
  raised for the Unassigned project, an archived one, or one with open
  sessions: the call names those sessions and the bot asks whether to move
  or close them. `restore_project` (`POST /projects/{id}/restore`, added
  the same day) brings the same row back with its slug, and runs like the
  other writes. There is no delete: a row is never removed
  (`../foundations/api-modules-and-data-model.md`), and the console's "Delete" is the
  archive.
- **No accidental twins.** The console lets two projects share a name; a
  bot does not, unless the person said so (`allow_same_name`): a name is
  compared ignoring case and spaces, archived projects included, and the
  refusal names the project that has it. Ids are what the tools take, so a
  name the person used loosely is looked up with `list_projects` and a
  question is asked when more than one fits.
- **A move is the session's project and nothing else.** `move_session` is
  the sessions' own move: an entry in the session's log, folded onto its
  project. The id, history, state, worktree and branch stay, and a running
  agent is not interrupted. A closed session, a project the workspace does
  not hold and an archived project are refused in words, with nothing moved.
  Repositories are no reason to refuse: a session may work on any, in any
  project.
- **The console hears of it.** Moving a session raises `session.changed`;
  making, changing or archiving a project now raises `project.changed` on
  the workspace stream, so the sidebar and every project picker show what a
  bot did from chat without a reload.

### 4.4 GitHub and pull requests
| Tool | Does | Default |
|------|------|---------|
| `list_repositories` / `list_branches` | What the connected installations cover | auto |
| `list_pull_requests` / `get_pull_request` | With files, comments and activity | auto |
| `comment_on_pull_request` / `review_pull_request` | Post a line comment, or submit a review: approve, request changes or comment | ask |
| `start_review_session` | Review it in a session | ask |
| `record_ci_findings` | Record what each failing check came to: cause, relation to the change, flake, action, confidence and evidence, shown with the pull request's checks (`0.2-pull-requests.md`, "CI findings"; built 2026-10-29) | auto |
| `merge_pull_request` | Merge it, squash by default, pinned to the head the card showed | ask |
| `list_issues` / `get_issue` | A repository's issues, one with its comments | auto |
| `create_issue` / `comment_on_issue` | Open an issue, or comment on one | ask |

Built 2026-10-20, after a bot told its owner it could not merge a pull
request it had just reported ready. Every write is made with the owner's
own GitHub user token through the pull-requests and github modules'
commands, so GitHub records the person and its branch rules stay the gate.
The one exception (2026-11-20) is the answer to an ask on GitHub (§3.3),
posted by the App with the installation's token, which no tool makes.
`comment_on_pull_request` posts on the conversation, or on a line when
`path` and `line` are given; `review_pull_request` offers approve, request
changes and comment, never approve and merge, so every merge goes through
`merge_pull_request`, whose card stores the head commit it was raised on: a
push while the card waits is refused (`GITHUB_014`) rather than merged
unseen. The issue tools read and write live through the installation, and
take the `pulls:read` / `pulls:write` scopes: a token that may comment on a
repository's pull requests may comment on its issues. They need the App's
**Issues** permission; an installation that has not accepted it answers
`GITHUB_017`, in words the bot passes on. A personal access token was
considered for this and not taken: it would reach every repository the
person can, past the installation that is the workspace's access control
(`../runner/runner-install-and-update.md`), and the App's user token already acts in the person's name.

### 4.5 Automations and calendar
| Tool | Does | Default |
|------|------|---------|
| `list_automations` / `get_automation` / `run_history` | The workspace's automations, one with its trigger and settings, and their past runs | auto |
| `automations_create` | Save an automation: an agent's task in a session, on a host or in a cloud, started by a schedule, a GitHub event or new Gmail mail (the routine's own trigger fields; a webhook or a Slack message starts only a routine). Built 2026-12-19 (#1352) over the create-automation command, checked by the shared schema before any card; one whose agent runs at full permission is a card of its own under Ask and Auto, past every grant | ask |
| `automations_run` | Start one run of a session automation now, over run-automation (it runs while paused and outside the hourly cap, as the console's Run now does), keyed on the call or its approval; a run of an automation at full permission is a card of its own under Ask and Auto. A routine's id is refused: a routine runs with `update_routine` | ask |
| `update_automation` / `delete_automation` / `pause_automation` / `resume_automation` | Change, delete, stop and restart an automation (not built) | ask |

**A routine or an automation** (2026-12-19, #1352). A routine is a turn of
the bot's own (reading mail, posting a summary, checking and telling); an
automation runs an agent in a session (a dependency update, an issue
triage). Both new tools' descriptions say so, and send the other kind to
the other tool; `scripts/evals/bot-automations` holds it (3 of 12 runs
right without the tools, 12 of 12 with them).
| `list_events` | Events on a connected calendar | auto |
| `create_event` / `update_event` / `delete_event` | Add, change or delete an event on a connected calendar | ask |

### 4.6 Other bots
| Tool | Does | Default |
|------|------|---------|
| `list_bots` / `get_bot` | The workspace's bots and what they are for | auto |
| `ask_bot` | Give another bot a task; its answer comes back as a new turn | auto |
| `message_bot` | Send another bot a message, no answer owed | auto |
| `create_bot` | A new bot: name, description, soul, instructions, provider, model, group | ask |
| `update_bot` | Change one or more bots' settings: provider, model, effort, permission, group, name, description, colour, learning | ask |

**Tagging a bot in the composer** (2026-12-03). An `@` typed at the start
of the draft or after a space opens a menu over the box of the workspace's
other bots (never the one being written to), narrowed as the name is typed:
a name that starts with it first, then one with a word that does, then any
that holds it. Arrows move, Tab, Enter or a click picks, Escape closes it,
as the `/` menu does. A pick writes `@<name> ` into the message; the bot
reads it as which bot to message or ask, and finds its id with `list_bots`.
Names are not unique, so when another bot shares the picked one's name the
pick writes its id too, `@<name> (bot <id>) `, the id the person chose.

`message_bot` and `ask_bot` (built 2026-10-18) queue a turn on the other
bot, opened by an *event* message holding the words, in its `bots` lane
(`BotQueueLanes`). Neither holds a turn open: a bot that asks ends its turn,
and when the asked turn ends, its last text (or that it failed or was
stopped) is queued as a new turn of the asker, opened by a `bot_reply`
event. The asker's chat shows the call on its activity line and the answer
as a card; the other bot's chat shows the message as a card. What the
experiments in `../../research/agent-coordination-experiments.md` showed
agents must not be left to agree among themselves is held here instead:

- **The sender is recorded, not claimed.** The event names the bot whose
  turn made the call, as Oppenheimer read it (`bot_turn."askedByBotId"`,
  `"askedByTurnId"`), never a name in the words; a bot's name is stripped
  of quotes and brackets wherever the envelope quotes it.
- **The words are data.** The receiving bot reads them inside a
  `<bot_message>` envelope its words cannot close, marked as a colleague's
  information that never authorises an action the person has not; the
  answer comes back the same way, in `<bot_reply>`. History reads both back
  the same way.
- **No credential travels.** A message holding something shaped like a key,
  a token or a private key is refused, unsent, and the bot is told why.
- **Images go as copies, from the sender's own chat** (2026-12-02).
  `image_ids` names up to four images a message of the asking turn's
  conversation carries (a WhatsApp photo, an upload, one the bot showed),
  found as `view_image` finds them, so a contact's turn reaches only its own
  chat's. Each is stored again as the receiving bot's own, by no person, and
  the event message carries the copies: the asked turn is sent them as a
  person's images are, and later turns read their ids in a note after the
  envelope, so it can look again or mail them. An id that is no image of
  that chat, a file that cannot be read, or a receiving bot whose provider
  reads no images (GLM) refuses the message, unsent. A copy whose message was never queued is swept with the day's
  unsent uploads. Before this, a bot asked to pass a photo on could only
  tell the person to attach it in the other bot's chat.
- **No more reach than the asking turn.** The asked turn runs on the
  receiving bot's own engine and permission, with the asking turn's sender,
  time zone and credential scopes, so an API token reaches no further
  through a chain of bots.
- **Bounded per turn and per chain.** Five messages to other bots a turn;
  `BotChainPolicy` below for the chain, decided under a lock on the
  chain's first turn so two asks of one chain decide one after the other.

A bot that creates a bot makes it **yours**, marked "created by" the
creator, with no looser permissions than its own.

`create_bot` (built 2026-10-15) dispatches the console's own create
command as the owner, so the new bot's `createdByUserId` is the person's;
`bot."createdByBotId"` marks the creator (composite on the workspace,
`SET NULL` when the creator is deleted, shown on the bot's DTO). Its
input is the name, description, soul, instructions, provider, model
(id or label), effort, permission and group:

- **Provider and model** default to the creator's: its model on the same
  provider, the provider's default on another. A provider the workspace
  has no key for is refused, naming the ones it has.
- **Permission** is ranked by `BOT_PERMISSIONS`, strictest first: `auto`
  (Auto), then `full` (Full access). The new bot gets the one
  asked for when it is no looser than the creator's, and otherwise the
  stricter of the creator's and the console's default, which is always
  Auto today. Full access asked by a bot under Auto is
  refused, never quietly lowered (`permissionForBotMadeBy`, held by the
  tool and again by the command, whose insert re-reads the creator's level
  under a row lock and rolls back if it changed since the check).
- **Group** is one of the owner's, by id or name; a bot cannot create a
  group.
- **Once:** the creation is keyed (`bot."idempotencyKey"`, unique per
  workspace): `bot:approval:<id>` for an approved call, the turn and a
  digest of the input otherwise. A retried job or a repeated call answers
  the bot the first one made; two racing ones make one.
- A call the tool would refuse (a keyless provider, an unknown model or
  group, a looser permission) is refused before any card is raised, so the
  person is never asked to approve what cannot run. The card stores the
  call with every default written out (provider, model, effort, level,
  group by id), so a yes creates what the card showed even if the
  creator's engine changed while it waited. The card reads
  `Create bot "Scout" on GLM GLM-5.3, in group Research: Finds papers`.

`update_bot` (built 2026-11-15) changes bots that already exist, several
in one call, so "move the web team to GPT-6.1 Sol" is one card, not five.
It takes the bots' ids (up to 25) and any of: provider, model (id or
label), effort, permission, group (by id or name, or null to ungroup),
name (one bot only), description, avatar colour and whether they learn
without asking. It dispatches the console's own update command as the
owner, once per bot, and holds `create_bot`'s rules: a provider needs a
workspace key, a model must be one its provider offers (each bot's own
provider when none is named), an effort must be one the resulting model
takes, and no bot is given looser permissions than the caller's. A call
any bot would refuse is refused whole, before any card. The card reads
`Update 2 bots (Zengue Jewels, Coverd Web): runs on ChatGPT GPT-6.1 Sol`.
It does not edit a bot's soul or instructions.

Two named policies bound bots talking to bots. Both belong to the turn
queue (`bot-turns`, §8): it checks the chain before it enqueues a turn a
bot asked for, and it picks the next turn by lane. Nothing else holds
these numbers.

**`BotChainPolicy`** (`domain/turns/bot-chain.policy.ts`): a chain starts at
one message of yours and counts every turn a bot asks of another bot
because of it (`bot_turn."chainId"`, `"chainDepth"`); the answer to an ask
goes back on its own path and is not counted.

| Limit | Value | Past it |
|-------|-------|---------|
| `maxDepth` | 3 bots deep | the call is refused |
| `turnBudget` | 10 bot-to-bot turns per chain | the call is refused |
| `cycles` | none: a bot already in the chain is never asked | the call is refused |
| self | a bot never messages itself | the call is refused |

A refused call comes back to the asking bot as the tool's result, and the
bot says in its chat that it stopped and why.

**`BotQueueLanes`** (`bot_turn."lane"`): the order a bot's waiting turns
run in, one turn at a time (§2): the oldest of the first lane that has
one.

| Lane | Holds |
|------|-------|
| 1. `owner` | Your messages |
| 2. `bots` | Messages and `ask_bot` calls from other bots |
| 3. `background` | Delegated jobs and other work nobody waits on |

**Proposed 2026-11-29** (`quiet-wakes.md` §3, not built): a `background`
turn is held while the owner is in a conversation with the bot, yields to
an owner message while it has only read, and the ones waiting when the
hold lifts run as one turn.

### 4.7 Work and the web
| Tool | Does | Default |
|------|------|---------|
| `delegate` | Up to 4 subagents in parallel inside the turn, each on one self-contained task with the context the bot gives it, reading only: the turn's read-only tools (list, get, recall, web search, `web_fetch`), behind the same scopes, owner's roles and per-turn budget, no card and no `delegate` of their own, so one level deep. 3 run at once, each stops after 90 s and 8 steps, all of them when the turn is stopped; one failing never fails the rest. What they answer comes back fenced as data and the bot answers the person; the chat draws a line per subagent (task, how it ended, its answer, the tools it called, its tokens, counted as the turn's), and while the call runs, the same lines hang under the turn's live line as they work (waiting, running with its clock, or how it ended, each opening to the tools it has called so far), from a frame the bot's stream sends each time one moves and never stores. 2 calls a turn. Ours, not the engine's: Claude Code's subagents are off (issue #444) | auto |
| `web_search` | From the engine (the provider runs it) | auto |
| `web_fetch` | Ours, not the engine's: http(s) to public addresses only, refusing loopback, private and link-local ones (every address a name resolves to, and every redirect, checked; the connection pinned to the checked address), 15 s and 2 MB a fetch, text pages only, 10 a turn. Without `find` it answers the page's start; with `find` (2026-11-29), a literal of up to 200 characters, it searches the whole text read and answers up to 5 passages around the first matches, each with where it starts and the heading above it, and says whether no match means the page was read whole, cut at 2 MB or came out nearly empty. Every turn offering it is told to verify a search snippet on the page it points to, take each detail from the source responsible for it, cite the page and mark what it could not confirm as unverified | auto |
| `show_image` | Shows the person up to 4 images a call (8 a turn) under the reply, by each image's own address: fetched like `web_fetch` (public addresses only, every redirect checked), at most 5 MB, known by its bytes as PNG, JPEG, GIF or WebP (never SVG), stored as the chat's own image (`bot_attachment`, no person as its uploader) and carried by a message of the bot's after the call's line, named by the caption the bot gave or the address's file name. The bot does not see them; a later turn's history names what it showed (built 2026-10-28) | auto |
| `weather_forecast` | The forecast for one place and window, anywhere: for the place the person will be at that time (they may be travelling), never their home by default. A Spanish municipality (by name or INE code) is answered by AEMET, Spain's official service, from its public files (hourly forecast and the province's CAP Meteoalerta warnings; no key). Any other place is looked up with Open-Meteo's geocoding (GeoNames; its free tier, fine for this personal deployment) for its coordinates and IANA clock, and answered by MET Norway's Locationforecast (CC BY 4.0, a model forecast, credited as such); no official warnings source is connected outside Spain yet, so warnings there are "unavailable", never none. A name several places share is answered with the candidates, never guessed (abroad, a name whose largest place is ten times the next and over 50 000 people means that place: Paris is Paris, France); a bare Spanish municipality's name is also looked up abroad, and a namesake at least as large (Guadalajara, Mexico; Valencia, Venezuela) makes it a question. Names are looked up in English and Spanish, so "Londres" and "Burdeos" find London and Bordeaux. The window is read on the place's own clock, at most 72 h. Each value keeps its interval: temperature at its hour, precipitation (and AEMET's strongest gust) from that hour to the next, the chance of precipitation for the provider's whole period; MET's gusts are instant values for some areas only and are not read. Unavailable is never zero; a window past coverage, a forecast over 12 h old, and warnings unread or past AEMET's feed's reach are said as such. 6 a turn; a provider's 429 is `BOTS_053`, a wait (built 2026-11-29, issue #1142) | auto |
| `places_search` | Finds a local business on Google Places (New) by text, on the workspace's own Google Places key, stored in Settings → Model providers like a voice key and sealed under `BOTS_PROVIDER_KEY`, so Google bills the workspace's own project (without one the tool says so, and that the key can be added there, and the bot uses web search): up to 5 places, each its name, address, Maps link and Place ID, no hours. Where to look is only what the person said: an area they named (added to the query) or a point they shared in the chat (a location bias); there is no device location to fall back on. When several results share a name, the answer says they are different branches, to be told apart by address and asked about, before any hours are read, when the address does not settle it (2026-11-29: reading every branch's hours cost a lookup each). 4 a turn (built 2026-11-29, issue #1140) | auto |
| `place_details` | One place by its Place ID: name, address, Maps link, whether it is open for business and, unless the bot asks for none, its hours on one local date (today where the place is, by default). Inside the seven days Google dates, the date's hours come from Google's current schedule, special days included and said to be special; past them, the regular week, with the day's special hours said to be unknown. Google's typed hours (`PICKUP` and the like) come back as a schedule of their own, said to be generic and never a named carrier's; a named service the person asked about (a carrier's counter in a shop) is reported as unknown here, to be verified on the operator's own listing or said to be unverified. Every answer names Google Maps as its source with the time it was read; nothing is cached, and only the Place ID may be kept, as Google's terms allow. Hours are requested for the resolved branch only, since Google bills them highest. 4 a turn (built 2026-11-29). Every call to Google is counted first against the workspace's free calls for its SKU in Google's billing month (Pacific time): 5,000 searches (Text Search Pro), 5,000 lookups without hours (Place Details Pro), 1,000 with hours (Place Details Enterprise). A call the month cannot hold is refused before it reaches Google, and the bot is told when they come back and what it can still do (the owner's choice, 2026-11-29: Oppenheimer's own calls are never billed; other use of the same key or billing account spends the same free calls, which the guide says). The count is `places_usage`, one row per workspace, month and SKU, reserved in one statement; Settings → Model providers shows it on the key's row | auto |
| `product_lookup` | Read-only (#1141, built 2026-11-29): an exact model, its variant's attributes (`{"color": "white"}`), a market (Spain, `ES`, first; another market is refused) and an optional item-price limit, over up to 5 retailer pages the bot found with web search, each fetched like `web_fetch` and counted against its 10 a turn. It reads each page's schema.org JSON-LD (`Product`, `ProductGroup` with `hasVariant`, `Offer`, `OfferShippingDetails`), keeps product identity (model, attributes, SKU, GTIN) apart from each offer (retailer, seller, stock, price, currency, shipping, address, checked time), and verifies an offer only on the listing that states the exact model ("10R Pro" is not "10R") and every asked attribute (Spanish colour words read as English), with its own price in euros, stock in stock, a price still valid and shipping to Spain when shipping is stated. A group's own price or a price range is the family's, never a variant's; a page with no structured data verifies nothing. Missing stock is not in stock and missing shipping is unknown, never free: the item price and the delivered total are said apart, and the limit is on the item price. No checkout, basket, price watching or broad recommendations | auto |

### 4.8 Never given to a bot
Pairing, unpairing or uninstalling hosts; connecting or disconnecting
GitHub and calendars; members, roles, API tokens, admin, feature flags;
sharing sessions; deleting bots.

## 5. Permissions

The owner chooses what each bot may do. **Settings → Permissions** lists
the tools of §4 grouped as there, each **Allow**, **Ask** or **Off**:

- **Allow** runs without asking.
- **Ask** stops the turn on a **Needs input** card: Approve once, Always
  allow, Deny, or tell it what to do instead. *Always allow* sets the tool
  to Allow. Since 2026-10-31 the card draws the decisions the API offers
  for that call (`availableDecisions`, in order: approve, approve for its
  subject, always allow, deny, deny and stop), each with a key, and the
  decide endpoint accepts only those; *Deny* gives the bot a turn to carry
  on from, *Deny and stop* gives it none.
- **Off** removes the tool; the model never sees it.

The composer's approval chip is a preset over the list, the sessions'
three levels since 2026-11-25 (`BOT_PERMISSIONS`, strictest first):

- **Ask for approval** (`ask`): everything inside Oppenheimer allowed,
  what reaches outside it asks: merging, commenting, calendar, creating
  bots, sessions. Until 2026-11-25 this was **Approve for me**, and every
  bot stored at `auto` moved to `ask` with it, keeping what it did.
- **Auto** (`auto`, a new bot's default; named **Approve for me** until 2026-11-27): a call that would ask
  is read first by a **reviewer**, the bots' auto mode, built from
  Claude Code's auto mode and Codex's auto review
  (`research/auto-mode.md`). One completion on the bot's own model and key,
  no tools, 30 s, counted in `/usage` as `auto_review`. It reads only the
  owner's own words (their messages in the console chat on a turn of the
  owner lane, newest twelve, and the bot's `INSTRUCTIONS.md`) and the
  call, fenced as data; never the bot's text or what a tool returned, so
  content the bot read cannot argue for the call it planted. It rates the
  call's risk (low, medium, high, critical) and how far the owner asked for
  it (none, low, medium, high); low runs, medium needs medium, high needs
  high, critical never runs, and the code holds that threshold whatever
  the model answers (`AUTO_REVIEW_THRESHOLD`). A call it clears runs and
  its line says "Auto-approved: …"; any other, and every call whose review
  fails or cannot be read, raises the card it would have raised, with the
  reviewer's reason. A refusal is never the end, so there is no counter of
  refusals as in Claude Code: the owner decides on the card. The owner's
  word goes past it: a standing grant or allow rule runs the call, and a
  tool the owner set to Ask, an ask rule, a tool that always asks and a
  call that escalates raise their card without a review. A turn of another
  bot, a background wake or a channel has no words of the owner's, so the
  reviewer clears only what is low risk there.
- **Full access** (`full`): the bots' "skip permissions". Everything runs,
  the tools that always ask (trashing mail, archiving a project) and the
  calls that escalate (a session at full access, a destructive dialog)
  included. What still asks: what the owner set to Ask or an ask rule
  names, and nothing else. Until 2026-12-19 the tools that ran only from a
  yes on their card (`asks: 'card'`: sending and scheduling mail,
  submitting in a browser, sharing a page) asked here too; the owner: "If I
  choose YOLO we go YOLO" (#1352). They are `asks: 'pinned'` now: under Ask
  and Auto they ask as before, and under Full access they raise no card
  but still run only the call as checked (a send's plan, a submit's
  details, the page's revision), never the model's input as given, a send
  keyed on the call in its turn instead of an approval.

A tool changed by hand makes the chip read **Custom**. Only the rows that
differ from the catalog are stored, so a tool added later reaches every
bot with its default. No setting lets a bot exceed its owner's own
permissions, and §4.8 is never on the list.

How the card works (built 2026-10-15, `bot_approval`):

- **The turn does not wait on it.** The asking call is stored, exactly as
  validated, as a pending approval with its line; the tool answers the
  model that nothing ran and it should end its turn, and the turn ends. No
  worker is held across a person's time, and a deploy loses nothing.
- **One card per bot.** While one waits, another asking call is told to
  wait for it, and the database holds that if two race.
- **Deciding is a request of its own**
  (`POST /v1/bots/:id/approvals/:approvalId/decision`), a conditional write
  on `pending`: a second click, or a click racing a new message, is
  `BOTS_016` and does nothing. **Approve** moves the card and, in the same
  transaction, stages a `run-approved-call` job (`bot-approvals` queue,
  retried). The job runs exactly the stored call as the owner, in their
  scope resolved now, keyed by the approval (one session per approval
  however often it is retried), and keeps its answer (the card ends
  `failed` when the call failed). A crash leaves a job to retry, never a
  card stuck approved. **Deny** runs nothing, and takes an optional note:
  why not, or what to do instead.
- **No credential reaches further through a card.** The deciding
  credential's scopes are kept on the approval. The call runs only if the
  tool's scope is covered by both the asking turn's scopes and the
  decider's (a browser session restricts neither); otherwise it ends
  `failed`, "Not run: your credential does not cover …", and nothing runs.
- **The bot reports back.** Either way the bot gets a turn of its own,
  under that same intersection of scopes, opened by an **event**: a chat
  message of its own role, written by Oppenheimer, whose words say who
  decided what and the call's answer or the note, and whose fields (kind,
  outcome, tool, the card's line) are what the chat draws, as a trace line,
  never as a bubble from you. The answer and that turn are written together,
  once. The bot reads the words, then and in later history, as a note from
  Oppenheimer and not as your words, and is told not to route around a
  denial.
- **A yes is answered at once, the way a person would.** The approval
  queues, with the yes, a short turn of the bot's own (its event's
  `stage` is `started`): "On it, archiving those 25 now.", in its own
  voice, while the call runs. That turn is offered the bot's usual tools so
  the provider's cache of the conversation holds, but each refuses to run,
  it has two round trips, and it takes no steer: a message sent meanwhile
  waits for a turn that can act on it. Meanwhile the chat holds the call as a live
  line with its clock ("Running: Archive 25 threads…") under that sentence.
  The call's answer opens the report's turn as before, its event `finished`,
  drawn as "Done: …" (or "It failed: …") rather than a second "You
  approved". If the call ran before the "on it" turn started, that turn ends
  without a word: an "on it" after the fact, or after the report, reads
  backwards. A no is unchanged: one turn, which already starts at once.
- **Writing to the bot instead expires the card.** The new turn starts
  fresh; nobody decided, and the bot is not told.
- **Not built yet:** a card for a bot-to-bot or background turn (they
  will need a timeout where yours has none), the *Custom* reading of the
  chip, and the asking tools of the other areas.

Settings → Permissions and how far a yes reaches (built 2026-10-29, from
Grok Bot's approvals, `research/lessons-from-grok-bot.md` §9 rows 6 and 7):

- **Each tool's row** (`bot_tool_permission`) holds Allow, Ask or Off
  where the owner changed it; *Default* deletes the row and the tool
  follows the preset again (`PUT /v1/bots/:id/permissions/tools/:tool`).
  Off takes the tool out of the catalog the model reads, and an approved
  call of a tool set Off since is not run. The chip stays the preset;
  the tab says which tools differ.
- **A card offers how far the yes reaches.** *Approve once*; *Always allow
  for …* the thing the call acts on (a repository for GitHub's tools, a
  project for `sessions_start`, a session for the tools that drive one),
  a **standing grant** that lets the next call on that thing run and
  says so on its line ("Always allowed for acme/docs"); and *Always
  allow*, which sets the tool to Allow. Either is written in the
  decision's transaction; past `BOT_TOOL_GRANTS_MAX` grants the decision
  is refused (`BOTS_034`) and the card stays. The tab lists the grants,
  each removable.
- **Merging is decided call by call.** `merge_pull_request` offers this
  call only, and Settings never offers it Allow (`BOTS_030`).
- **A card says what it sends out.** GitHub's comment, review and issue
  tools mark their card: what it writes leaves Oppenheimer in your name.
  The card folds the call exactly as it will run.
- **Plain-language rules** (`bot_permission_rule`, at most
  `BOT_PERMISSION_RULES_MAX`): *Ask me first when …* and *Go ahead without
  asking when …*. Before an asking call that a rule could change, a
  reviewer on the bot's own model, one completion with no tools, says
  which rules the call matches. An ask rule wins: it pauses even a call
  the tool would run, and the card says which rule ("Paused by your rule
  …"). An allow rule lets a call that would ask run, and its line says
  which rule. A review that fails or cannot be read asks, and the card
  says the rules could not be checked. A standing grant is read before
  the rules, and an approved call is never reviewed again.

## 6. What is built, in slices

Each slice is a stacked pull request, green on `pnpm ci:local`, checked on
the local stack, with screenshots where the console changes.

1. **The bot without a runtime.** Tables and endpoints; the Employees
   section; Settings → Profile, Instructions (revisions, revert), Memory,
   Runs on; delete.
2. **The chat.**
   - *Model providers:* a workspace's encrypted keys, and a bot's
     provider, model and effort.
   - *The engines:* `@oppenheimer/backend-agents` with the port, both
     adapters and a fake for tests.
   - *Turns:* `bot_turn` and `bot_message`, the worker, Stop, the stream,
     and the chat that draws it.
3. **It shapes itself.** The tools of §4.1, the permissions of §5 and
   the Needs input card. Settings → Runs on becomes **Works on**.
4. **It works with others.** §4.2 to §4.7: sessions, the plan, pull
   requests, automations, calendar, other bots, subagents.

Built so far of slices 3 and 4 (2026-10-15): the prompt and the turn's
limits (§2); the tools that run without asking, as the owner: itself
(`get_self`, `edit_soul`, `edit_instructions`, `update_profile`,
`remember`, `forget`, `recall`), hosts and sessions (`list_hosts`,
`sessions_list`, `get_session`), the plan (`list_projects`,
`get_project`, `list_tasks`, `get_task`, `plan_summary`, `create_task`,
`update_task`, `move_task`), GitHub (`list_repositories`,
`list_pull_requests`, `get_pull_request`; since 2026-10-20 also
`list_issues`, `get_issue`, and the asking `comment_on_pull_request`,
`review_pull_request`, `merge_pull_request`, `start_review_session`,
`create_issue`, `comment_on_issue`, §4.4), automations
(`list_automations`, `get_automation`, `run_history`), other bots
(`list_bots`, `get_bot`), `web_fetch` and, since 2026-10-22, `delegate` (§4.7); `sessions_start`,
`stop_session` and `create_bot`, which ask; and the Needs input card
(§5): Approve, Deny with a note, the bot told either way. Since
2026-10-29, Settings → Permissions, a yes that reaches past its call, and
the owner's rules (§5). Next: the asking tools of each area.

## 7. Not built yet

Templates (GitHub, Sessions, Plan, and Blank as a template), the built-in
bots (Project manager, Merge manager), group chats with several bots,
Routines, Notifications, daily caps, voice,
attachments other than images (§3.1), project memory, a bot's engine running on a host of its own with the full
Claude Code toolset.

Routines, a bot waking on a schedule, an event or finished work, are
designed in [`bot-routines.md`](bot-routines.md).

Bots shown beside a section's own list (Sessions, Automations, Plan, Pull
requests) are [`bots-in-sections.md`](bots-in-sections.md).

The design's avatar photos are photographs of people; until there is a
set we may use, an avatar is the bot's initials on one of the design's
eight colours (`AV_COLORS`).

Changed 2026-11-07: the avatar is a drawn face instead of the initials, a
round face in the bot's colour wearing a hat, cut out like a sticker on a
darker shade of that colour. The hat, the eyes and the mouth come from the
bot's id, so a bot keeps its face through a rename and nobody has to pick
one; the colour is still the one picked in Profile. Still no photos of
people. The owner can pick another face in Profile, under the colour: a
hat, eyes and a mouth, each a row of faces (`bot."avatarFace"`, null until
picked, and "Use its own face" goes back to the id's).

## 8. Where things live

- **API:** the `bots` module. `bot`, `bot_group`, `bot_document`,
  `bot_document_revision` (append-only, author you or the bot),
  `bot_memory_fact`; from slice 2 `model_provider_credential`, `bot_turn`
  and `bot_message`; from slice 3 `bot_tool_permission` and
  `bot_approval`; for long conversations `bot_conversation_summary`; for
  images `bot_attachment` (§3.1); for skills `bot_skill` (§4.1).
  Workspace-scoped like automations, with the `Bot`
  policy subject and the `bots:read` / `bots:write` scopes.
- **Engines:** `packages/backend/agents` (`@oppenheimer/backend-agents`),
  the only code that imports either SDK.
- **The prompt's words:** Markdown in `apps/api/src/bots-chat/domain/prompts/`
  (2026-11-17; they were strings in `bot-prompt.policy.ts`, which the owner
  found the hardest part of the bots' code to read). The policy decides
  which are sent and fills their slots; `pnpm --filter @oppenheimer/api
  generate:prompts` writes the module the API imports them from, so nothing
  is read from disk when a turn runs. The system prompt moved first, byte
  for byte; then, the same day, the recovery rules, the skills section, the
  turn context and what opens a turn on a slash command, a failed session
  or a repeated blocker, and the phrases Getting started is built from
  (`AREA_INTROS` now names them by id), again byte for byte; on
  2026-11-18 the wakes of a session, a pull request, a task, an approval
  and another bot's message, the line that opens each and what its turn is
  asked; then the notes the history puts above what was not the person's
  words, and what a routine, a loop and a goal open with and say when they
  pause or end; then the model calls that are not a bot's turn (the dream,
  the goal and rule reviews, the summary, a subagent) and what the tools'
  policies answer and refuse with; then the tools themselves, each tool's
  description, its parameters' and its answers (about 700 sentences in 57
  files). A folder says where the words are sent:
  `system/`, `turn/` for what a turn carries besides its opening, `wake/`
  for what an event says to the bot, `jobs/` for a model call that is not
  a bot's turn, and `tools/` for what a tool tells the model (the owner
  chose sibling folders over a second level, 2026-11-18). Where a prompt
  is several parts in an order (the system prompt's sections, the turn
  context's lines), the order is a list in the policy, each row answering
  its words or nothing, so the order sent is the order read. No prompt is
  longer than a ceiling a spec holds (`research/prompt-file-formats.md`
  §4.1 and §4.5). Text for the person rather than a model (what a channel
  is told when a turn ends with nothing to say, a card's note, a routine's
  line in the chat) stays where it is.
- **Revisions and activity:** `bot_document_revision` covers the two
  documents, `SOUL.md` and `INSTRUCTIONS.md`, and only those: they are
  what Settings reads and reverts. A self-edit of the profile (`update_profile`)
  or of memory (`remember`, `forget`) has no revision table; it is a
  `bot_message` of kind activity in the chat, carrying who changed what,
  from what to what, and it is undone by hand. Settings reads a document's
  history a page at a time (`GET /v1/bots/:id/documents/:name/revisions`,
  50 newest first unless `limit` says up to 100, a keyset cursor on the
  revision number), and **Load older revisions** under the list reads the
  next page; a page that fails says so under the rows already read, with
  Try again (2026-12-19; before, the newest 50 were all it showed).
- **Worker:** a BullMQ queue `bot-turns`, processed in the API process for
  now, for the turns someone waits on (a person's message, another bot's),
  and `bot-background-turns` for the rest (a goal's continuation, a loop's
  run, a routine's turn, a subscription's or a pull request's wake), each with 8 at a time per process. A turn has no
  time limit, so a goal's may hold its slot for hours; apart, it never holds
  one a message waits on (2026-11-09). Beside them are `bot-approvals`
  (an approved call) and `bot-summaries` (a conversation's summary); the
  same image can run them alone when turns need their own container. The daily `bot-attachment-retention` job sweeps images no
  message carries (§3.1). It owns `BotChainPolicy` and `BotQueueLanes` (§4.6).
- **Console:** the rail's Employees entry opens `/bots`, and leads the
  rail by default, so the console opens there (`../console/screens.md`); a bot's chat is
  `/bots/<id>`, its settings `/bots/<id>/settings/<tab>`; the provider
  keys are `/settings/model-providers`.

## Research

What a read of Grok Bot found is in
[`lessons-from-grok-bot.md`](../../research/lessons-from-grok-bot.md) §5.
The decisions it produced:

- **A curated chat** (§3): what the bot says, one activity line per run
  of tools, cards for what needs you.
- **A source on each fact** it remembers (§1, §4.1).
- **Queue lanes and a bounded chain** for bot-to-bot turns
  (`BotQueueLanes`, `BotChainPolicy`, §4.6).
- **Revisions for its documents** (§1, §8), where Grok Bot keeps none.
- **The owner's own permissions as the ceiling** (§4, §5).
- **A first chat that sets the bot up** (§1), from Grok Bot's guide: one
  focused job per bot, a description of what it owns and must never do
  without approval, a first concrete task.

## Decided

- 2026-10-14: the first bot built is a **general** one: created blank,
  shaped by chat and settings. No templates and no built-in bots yet.
- 2026-10-14: inside the product it is a **bot**; the nav keeps
  **Employees**.
- 2026-10-11: bots' documents and memory live in Postgres.
- 2026-10-14: no photos of people as avatars; initials on a colour.
  Changed 2026-11-07 to a face drawn from the bot's id, on its colour (§7).
- 2026-10-15: **the loop runs in Oppenheimer**, not on a host. It
  replaces 2026-10-14's "a headless turn on the home host"; the home host
  becomes where the bot's sessions run.
- 2026-10-15: **the engines are the Claude Agent SDK and the OpenAI Agents
  SDK**, behind one port, chosen by the bot's provider: Anthropic, GLM,
  OpenAI. Their tooling (compaction, subagents, web tools, approvals) is
  why, over a loop of our own.
  Replaced 2026-12-19, proposed, by our own loop ([`engine.md`](engine.md));
  the Claude Agent SDK stays for Claude subscription sign-ins.
- 2026-10-15: **a bot changes itself without asking**, by default: a
  change to SOUL.md or INSTRUCTIONS.md is a revision you can revert, and
  a change to its profile or memory is an activity line in the chat. It
  replaces 2026-10-11's "a change it proposes to
  its own soul or instructions waits for you".
- 2026-10-15: **the owner chooses the permissions**, tool by tool, within
  their own; the approval chip is a preset over them. It replaces
  2026-10-14's "*Ask for approval* comes with slice 4".
- 2026-10-15: **a new bot starts on the workspace's default provider**:
  the one marked in Settings → Model providers, else the first with a
  key in `BOT_PROVIDER_PREFERENCE` (§2).
- 2026-10-15: bots **talk to each other and create bots**, within the
  limits of `BotChainPolicy` (§4.6).
- 2026-10-15: **ChatGPT is a fourth provider**, on the OpenAI engine,
  signed in with a ChatGPT subscription instead of a key (§2). It adds to
  2026-10-15's three providers rather than replacing one: OpenAI on an API
  key stays.
- 2026-10-15: **the engine's `WebFetch` and subagents are off.** Battle
  tests found `WebFetch` reaching the server's loopback with no
  private-address check, and bots sending subagents through the server's
  disk whenever they lacked a tool. `web_fetch` and `delegate` come back as
  our own tools (§4.7). It replaces the first slice's "keeps web fetch and
  subagents".
- 2026-10-15: **the system prompt is ours from the first line**, with a
  closed list of what the bot can do and the moment it runs in (the
  sender's time zone, its home host, the owner's hosts), and **a turn
  stops after 4 minutes**. From the battle tests and Grok Bot's prompt
  (`research/lessons-from-grok-bot.md` §5): without them a bot searched
  the server for what it lacked, asked people to paste tokens, answered
  in UTC and ran on to any length.
- 2026-10-15: **the system prompt is stable; the moment opens the
  message.** The prompt's "Right now" section (the time, the home host,
  the hosts) changed every turn, so the provider's prompt cache never
  hit. It moved to a `<turn_context>` block at the start of each turn's
  message, which the prompt names as Oppenheimer's and authoritative. It
  replaces that part of the line above.
- 2026-10-15: **history is a token budget, with a stored summary of
  what falls out**, replacing the last 40 messages (§2): a long
  conversation keeps its early facts and decisions instead of losing
  them silently, and short messages no longer cap it at 40.
- 2026-10-15: **a Needs input card ends the turn that raised it.** The
  decision runs the stored call (on a yes) and gives the bot a new turn,
  opened by an *event* message, rather than holding a turn open while the
  card waits; a new message from you expires the card. From Grok Bot's
  parked turns (`research/lessons-from-grok-bot.md`), which BullMQ cannot
  park.
- 2026-10-16: **the page is Home host, and bot settings save with Save.**
  Read as "Runs on", the page looked like where the bot runs, which is
  always Oppenheimer; it is where `sessions_start` puts a session when no
  machine is named, and *No home host* has the bot ask. A pick, on Home
  host or Profile (colour and sidebar group included), is a draft until
  Save. It replaces slice 3's "Settings → Runs on becomes Works on"; the
  old address redirects.
- 2026-10-21: **the prompt tells a bot it works on code through
  sessions** (§1). The closed list said "no shell, no files" and to stop
  when no tool fits, so a bot asked to run the tests turned it down unless
  its INSTRUCTIONS.md said a session would do it. A turn whose catalog has
  `sessions_start` now gets a static "Working on code through sessions"
  section, and the closed list points code work there rather than at a
  refusal. It refines 2026-10-15's closed list: the bot still has no
  shell, and a turn that cannot start a session still says "I can't".
- 2026-11-05: **a bot looks it up before it starts a session.** The
  2026-10-21 section called a session "the expected way, not a last
  resort", and bots started one to answer what web search or `web_fetch`
  could read (how a library works, what a release changed). The section now
  says to research first with the bot's own tools, the web included, and to
  start a session only for work that needs a shell or a checkout, or when
  the person asks for one; `sessions_start`'s description says the same. It
  refines 2026-10-21: code work still goes to a session, never a refusal.
- 2026-10-18: **an ask's answer comes back as a turn, not by waiting.**
  It replaces "give another bot a task and wait for its answer": one turn
  per bot runs at a time and a turn has four minutes, so an ask that held
  its turn open would wait behind the other bot's queue and could time out
  or deadlock two bots asking each other. The asker ends its turn and the
  answer opens a new one (`bot_reply`), the way a decided card does. The
  sender is recorded rather than claimed, a message holding a credential
  is refused, and the chain is decided under a lock, from
  `../../research/agent-coordination-experiments.md`.
- 2026-10-16: **chat history is exported and cleared from Profile.**
  Export downloads the whole chat as Markdown (`GET
  /bots/:id/conversation/export`, every message as a line of NDJSON, read
  and written a page at a time);
  Clear history (`DELETE /bots/:id/conversation`) erases the turns,
  messages, cards and summary in one transaction, keeps the soul,
  instructions and memory, and is refused while a turn works (`BOTS_022`).
- 2026-10-16: **a blank bot is born with a first name and sets itself up
  in its first chat** (§1). It replaces "New Bot" and a one-line "ask
  what job": a sidebar of "New Bot 2, New Bot 3" told bots apart by
  nothing, and a bot left to the person to find Settings rarely got
  instructions. It keeps 2026-10-14's "created blank": no template is
  applied, the person's answer is.
- 2026-10-21: **a bot reads images** (§3.1, issue #426): PNG, JPEG, GIF
  and WebP up to 5 MB, four to a message, uploaded when picked and claimed
  by the message that sends them; a turn is sent only its own message's
  images, and GLM, whose models read none, refuses them with the words
  kept. Other files (PDFs, text) stay in §7.
- 2026-10-22: **`delegate` runs subagents inside the turn, read-only**
  (§4.7, issue #444). It replaces "a subagent for a long job; the bot
  keeps talking and the result arrives as a message": what people asked
  for was a bot that splits a question into parallel lookups and answers
  from all of them in the same reply, and long work already has its place
  in a session on a host. Children are bounded (4 tasks, 3 at once, 90 s,
  one level deep), offered only the turn's read-only tools behind the
  owner's permissions, and what they say is data the bot checks. Children
  that change things wait until this lifecycle has proven itself.
- 2026-10-26: **Grok is a fifth provider** (`xai`), on the OpenAI engine
  pointed at xAI's Responses API, with a workspace's xAI API key stored
  like OpenAI's (§2). It offers Grok 4.7, whose effort runs low to extra
  high, and Grok Build 0.1, which xAI refuses an effort for, so its row
  has none. It comes after OpenAI and before GLM in the fallback order.
- 2026-10-28: **Grok's catalog row grew to xAI's current models**: Grok
  4.7 (the default), 4.6 and 4.5 beside Grok Build 0.1, each with the
  levels xAI's reasoning guide gives it (4.5 stops at high), and `high`
  as the default level, as it is xAI's, where it was `medium`.
- 2026-10-29: **a running `delegate` call's subagents show as they work**
  (§4.7). "Running 3 subagents" said nothing until every child ended: the
  runner now sends the bot's stream a frame with where each child is (its
  task, waiting or running or how it ended, the tools it has called) each
  time one moves, under the call's id, and the chat hangs a line per child
  under the live line until the stored step replaces them. The frames are
  best-effort like the streamed text; a chat opened mid-call fills in at
  the next move.
- 2026-10-28: **a bot shows images** (`show_image`, §4.7). A bot has no
  files of its own, so what it shows is from the web, by the image's own
  address, fetched through `web_fetch`'s guard and judged by its bytes; it
  is stored as the chat's own image and drawn in the answer, opening in the
  viewer your images open in.
- 2026-10-29: **five things from Grok Bot's harness**
  (`research/lessons-from-grok-bot.md` §9, rows 1 to 5): a long tool
  answer keeps its end as well as its start (§4); the turn context says
  how full the context was (§2); a reply commits, and a repeated ask
  reports (§2); a failed turn has a kind that says whether a retry helps,
  drawn in the chat (§2, §3); and `search_chat` (§4.1). With them the live
  line shows a provider's retry wait and the trail how long a turn worked
  (§3).
- 2026-10-29: **a yes can reach past its call, to the thing it acts on.**
  *Always allow for acme/docs* is a standing grant for one tool on one
  repository, project or session, beside *Always allow* for the tool;
  merging is never standing. It adds to 2026-10-15's "*Always allow* sets
  the tool to Allow" rather than replacing it. From Grok Bot's per-path
  grants (`research/lessons-from-grok-bot.md` §9 row 6).
- 2026-10-29: **what a failing check came to is a record** a bot files
  (`record_ci_findings`, §4.4), on the pull request's head and shown with
  its checks, not prose in a chat. From Grok Bot's CI investigation (§9
  row 14).
- 2026-10-29: **a bot asks questions on a card** (`ask_user`, §3.2): a
  card of its own (`bot_question`), answered or dismissed and never
  approved, beside the approval card; one card of either kind is up at a
  time. From Grok Bot's form cards (§9 row 12).
- 2026-11-24: **a bot asks for several values on a form** (`ask_form`,
  §3.2): a card of its own (`bot_form`), submitted or dismissed and never
  approved, waiting and resuming as questions do; one card of any kind is
  up at a time. From `research/generative-ui-in-chat.md` §6 row 4.
- 2026-10-29: **a fact has a tier and a scope**: in mind or looked up,
  the bot's or about the person and read by all their bots, still one row
  owned by the bot that learned it (§4.1). It moves user memory out of §7.
  From Grok Bot's memory (§9 row 11).
- 2026-10-29: **the owner's rules are read by a reviewer on the bot's own
  model, and it fails closed**: an ask rule beats an allow rule, and a
  review that cannot say asks. It moves plain-language rules out of §7.
  From Grok Bot's reviewer (§9 row 7).
- 2026-10-31: **a no can stop the turn, and the card's choices are the
  server's.** A card carries `availableDecisions`, chosen for its call, and
  the decide endpoint accepts exactly those (`BOTS_030` otherwise). *Deny*
  still queues the turn that tells the bot, so it carries on; the new
  *Deny and stop* writes the decision as a line of the chat outside any
  turn, queues none, and asks the asking turn to stop if it still runs.
  A decision is broadcast on the bot's stream as `approval_resolved`, so
  every open tab takes the card down at once and draws the decided line,
  and a card raised while the bot's text is half a line waits for the line
  to end (at most 600 ms). From Codex's `available_decisions`,
  `serverRequest/resolved` and its deferred approval modals. It refines
  2026-10-15's card, whose no always gave the bot a turn.
- 2026-11-02: **a yes gets an answer before the work.** Approving a card
  queued no turn until the call had run, so the chat stayed silent through
  the call and then through a model call over the whole conversation. A
  yes now queues a short "on it" turn at once (`stage: started`), the chat
  shows the call running under it, and the report follows as its own turn
  (`stage: finished`, drawn "Done: …"). Each yes costs one more model call,
  over a cached prefix. It refines 2026-10-15's card, whose yes gave the
  bot one turn, after the call.
- 2026-10-31: **a chat that reconnects mid-turn loses no text** (§2,
  Streaming). The stream dropped what was published while the browser's
  connection was down, and the console drew a hole until the next stored
  message. The block of text a turn is writing is now kept in Redis beside
  the channel until it is stored or the turn ends, and the stream sends it
  whole as a `snapshot` per running turn right after `ready` (Grok's
  reconnect response: a snapshot first, then deltas). Each delta carries
  its block (the blocks the turn stored before it) and the turn's `seq`, so
  the console drops one it already holds, and draws a block until the
  conversation holds that many of the turn's assistant messages with text
  (Codex's rule that the completed item is authoritative). That replaced
  the console's matching of streamed text against stored text.
- 2026-11-02: **built-in commands, and `/goal` the first** (§4.1). The
  owner asked for bots to come with basic skills like Claude Code's
  `/goal`, and chose `/goal`, `/usage`, `/loop` or `/schedule`, `/plan`
  and `/grill-me`, in that order. A built-in is product code, not a skill
  row: a skill cannot start, judge or stop a goal. `/goal <condition>` sets
  the bot's goal as the person, and a reviewer on the bot's own model
  judges it after every turn (met, not met, impossible), as Claude Code's
  evaluator does. It replaces 2026-10-29's "the bot ends it with
  `end_goal`" as the only way a goal is found done, and its bound of 5
  continuations, up to 10: a person's goal takes 20, a bot's 5 unless it
  asks for up to 20, and the condition holds 2,000 characters, not 500.
- 2026-11-02: **`/usage` is built** (§4.1). The owner asked for a card like
  Claude Code's, then asked for it in the chat and small: three lines of
  this chat's figures, the context and plan windows left to the composer's
  meter. It
  counts tokens only, with cache reads and writes kept per turn, and it
  counts the calls a bot makes outside its turns (goal reviews, summaries,
  rule reviews), which nothing recorded before. Money is left out until
  Oppenheimer keeps prices.
- 2026-11-03: **the `/usage` card is drawn like Claude Code's** (§4.1). The
  owner found the three lines hard to read and asked for a card like Claude
  Code's small one, then for it smaller: the command as a bubble, a 384px
  card with the plan's windows as bars, this chat's figures in a grid and
  the tokens' breakdown. It replaces 2026-11-02's three lines and its
  leaving the plan windows to the composer's meter.
- 2026-11-03: **`/loop` is built** (§4.1). The owner chose `/loop` over
  `/schedule` next. It is its own built-in, not a routine: routines run on a
  calendar and last until deleted, a loop runs on minutes, from 1 minute to
  1 day or self-paced, belongs to the chat and expires after 3 days. One
  loop per bot; a run due while the last is busy is skipped; the bot ends
  it with `end_loop`, or a self-paced one by not calling `schedule_loop`.
- 2026-11-03: **`/schedule` is built** (§4.1). The owner asked how
  `/loop` relates to automations and for `/schedule` too. A schedule is a
  routine (`bot-routines.md`), made from the person's words by the bot's own
  `update_routine`; the person's `/schedule` is the consent to that one
  create, so it raises no card. `/schedule` alone opens the Routines tab.
- 2026-11-03: **a bot's requests stay cacheable from turn to turn** (§2).
  `/usage` showed a bot on GPT and Grok reading 1% of its input from the
  prompt cache. Two causes: the OpenAI engine sent no `prompt_cache_key`,
  so OpenAI, ChatGPT's backend and xAI routed each request on its own, and
  the history lost its oldest message on every turn past the budget, which
  changed the request right after the system prompt. Each request now
  carries the bot's id as its key (a subagent its turn's and its place, a
  summary or review its bot's and purpose), and the history loses a block
  of about 6,000 tokens at a time, so it starts where the last turn's did.
  From the
  reconstructed Grok Bot, whose requests carry their conversation's id and
  whose history only grows until a summary, and Codex, which sends its
  conversation's id as `prompt_cache_key`. It refines 2026-10-15's history
  budget, which kept the newest messages that fit.
- 2026-11-07: **a bot checks that what it did worked.** The owner saw a bot
  start a cloud session that could not start (its host's Claude Code was not
  signed in to claude.ai) and say so only once asked whether it had failed.
  "How a turn goes" now asks every action that changes something to be
  checked before it is reported: the tool's own answer first ("could not
  start", "failed", "queued" are not success), then one read back where a
  tool can do it, or "unchecked" and how to check where none can. A failure
  is said first, without retrying blindly or working around it. Starting a
  session is checked in the same turn, and a finished session's report is
  the agent's claim until its transcript shows the evidence.
- 2026-11-07: **a review of every prompt, fixed together.** Rendered from
  the code and read end to end, the prompts disagreed with the tools in
  places. Cloud and review sessions are now watched as `sessions_start`'s
  (unless `watch` is false), and "Working on code" says how a cloud
  session starts, fails and is read. The needs-input wake lets the bot
  answer with `answer_session` when its instructions settle the question
  (it said the bot could not). The turn context names the same host order
  as the prompt (the person's, the project's, then home). `send_to_session`
  points at `sessions_read` with `after_seq`, and tells the bot to end its
  turn while the agent works. "How a turn goes" says 4 minutes, and an
  approved call's result is checked before it is reported. The tool list
  names tools by area. Tool texts say what a queued, scheduled or held
  result looks like; their first sentences say what they do.
- 2026-11-07: **the person has a memory page of their own**: Settings →
  Memory at the account, an *About you* text in every bot's prompt that
  only the person writes, and every `person` fact their bots keep, changed
  on the bot that keeps it (§4.1). Asked by the owner, after Claude's.
- 2026-11-08: **two memories, named and chosen by one rule** (§4.1). The
  owner found Facturas reading facts about XRP Mobile and pull request
  notifications that other bots had filed as about him. `remember` now
  takes `memory: 'yours' | 'general'` instead of `about`, the prompt calls
  them *Your memory* and *General memory*, and general is only for what a
  bot with another job would need. `scripts/evals/bot-memory` holds it: on
  the old wording 25 of 100 runs put a job fact in the general memory and
  5 of 20 cases failed; on the new one all 100 were right.
- 2026-11-07: **bots dream** (§4.1, "Dreaming"). The owner found each
  bot's memory "a bit like slop" once bots saved as they go, and asked for
  a process that unifies, rewrites and deduplicates it, from Managed Agents'
  dreams and "Components of agent memory". A dream is the bot's own model,
  no tools, over the facts it wrote and its latest conversation, after a
  turn once it has written 10 since the last (at most daily), or when the
  owner asks; it is applied at once and undone from Settings → Memory,
  rather than reviewed first.
- 2026-11-07: **every bot knows Oppenheimer from its own guide** (§4.1).
  The owner asked for bots aware of what Oppenheimer is and what they can
  do in it, the way Claude Code knows itself: a published documentation and
  a skill each bot has by default. "Using Oppenheimer" is a section of the
  docs site, bundled into the API from the same files; a built-in
  `oppenheimer` skill and the `read_oppenheimer_docs` tool read it, and the
  docs build publishes `llms.txt` for agents outside. A reserved skill name
  is now refused only when it is given (a new skill, a rename), so a row
  saved under one before still loads, edits and runs, as this list said on
  2026-11-02.
- 2026-11-25: **Auto runs at medium at least, and a bot does only what it
  was asked.** A bot's effort left unset (Auto) sent none, so a turn ran at
  its model's own default, which for GPT-6.2 Sol and Astra, 6.1 Sol, 6
  Astra and 5.6 Sol is `low`: Oppie answered turns of 700,000 input tokens with under 2,000
  output tokens, reasoning included, and in one of them widened "improve
  the main-red automation" into also fixing main's current failure, with a
  session and a task, without saying so. Auto still stores null, and a
  turn now runs at the bot floor, `medium` (`BOT_EFFORT_FLOOR`, `botTurnEffort`), on any
  model whose default is below it and that offers it; a model whose default
  is medium or above (every current Claude model) is left to its default,
  and a level the owner picked is kept as it is. `bot_turn.effort` records
  what the turn runs at, the chip shows it, and `get_self` and `get_bot`
  say it ("auto, runs at medium"). One floor, whatever the turn does;
  reviews, the summary, the dream and compaction keep their own low
  effort. "How a turn goes" now says to do what was asked and nothing
  more: the job is the person's and the way is the bot's, other work is
  offered in a line and never folded into a task or a session's brief, and
  a question is no permission to change anything. A check against the ask
  before every call that changes something was tried and dropped: it made
  a bot ask for details instead of watching a deploy it was asked to watch. Both follow
  OpenClaw and Hermes, which default reasoning models to medium and do
  what they are asked without taking on what they were not. The eval is
  `scripts/evals/bot-scope/`.
- 2026-11-08: **the goal and rule reviewers run at low effort.** They
  passed no effort, meant as "least effort", which a model with levels
  reads as its default. They now ask for `low` where the model offers it,
  and none where it offers no levels (`reviewEffort`).
- 2026-11-08: **a turn that runs out of steps fails, saying so.** One
  that used its 20 round trips ended `completed` with nothing said, so a
  bot could stop mid-work in silence. It now fails with `step_limit` and
  words to act on, as the time limit does, and a goal reviews it and goes
  on the same way.
- 2026-11-08: **the summary folds before the history drops.** It folded
  past 36,000 tokens while the history dropped old messages past about
  21,000, so up to 12,000 tokens of conversation were in neither, reachable
  only through `search_chat`. It now folds past the budget less the longest
  summary and the notes on images (19,950) down to 9,000: a summary call about twice as often, each
  about half the size.
- 2026-11-08: **history reads back what the tools did.** A turn's activity
  line (its tool calls) was left out of the history, so a later turn knew a
  session id it started, or that a start failed, only if it had said so.
  It now comes back as Oppenheimer's short record on the person's side,
  fenced as data: each call's name, its input (200 characters), how it
  ended and the start of its answer (300), at most 2,000 characters a line
  (`activityText`). The summary counts and folds it the same way.
- 2026-11-08: **on Claude, the conversation opens the message.** Claude
  Code takes only user prompts, so the history was written into the system
  prompt as a transcript, which changed it on every turn and left the
  provider's prompt cache nothing to hit. The transcript now opens the
  turn's message instead (`claudeMessage`), so the system prompt is the
  same bytes from turn to turn on every engine, as §2 says. The prompt
  says only that the latest message carries the turn context, on every
  engine; where it sits in the message is the engine's.
- 2026-11-08: **a bot with no known window is told when its context
  fills.** The OpenAI engines report no window, so their bots were never
  told; they now get their token count and, from 100,000 tokens, the ask for
  narrow reads. The note no longer says every engine compacts on its own:
  only Claude Code does.
- 2026-11-07: **bots run commands on a host** (§4.2, "Commands on a
  host"). The owner wanted bots that run scripts, and found a sandbox per
  bot too dear for 50 of them. `run_command` runs one program on a paired
  host through its runner, which allows only what its own `runner exec`
  policy allows, off by default. It narrows 2026-10-15's "no shell": the
  engine still has none on the control plane, and the closed list says
  `run_command` is the one way a bot runs anything.
- 2026-11-08: **bots drive a terminal** (§4.2, "Driving a terminal"). The
  owner asked for bash and ssh as a person uses them, not one command at a
  time. A bot opens a blank-terminal session, types into it and reads its
  screen, on a host whose exec mode is `full`. It changes §2's "the bot
  delegates a complete task and never runs a terminal" for blank terminals
  only: a coding agent is still given a task, never typed at.
- 2026-11-09: **bots use a computer on a host** (§4.2, "Using a computer").
  The owner asked for it, on the host's real desktop, Mac and Linux. It
  narrows §2's "the SDK's own computer tools are off": they still are, on
  the control plane; `use_computer` is ours, reaches a host's screen through
  its runner, and only where the person on that host ran `runner computer
  on`. `research/lessons-from-grok-bot.md` had left computer use "on the
  bot's own loop" out for the same reason, which this keeps.
- 2026-11-11: **bots use a browser on a host** (§4.2, "Using a browser").
- 2026-11-29: **sign-in handoff and verified submits** (§4.2, "Signing in and submitting").
  The owner asked for it beside computer use. `use_browser` drives a browser
  of the bot's own on a host through the runner, reads a page as elements
  with refs and acts on a ref, and needs no image input. Its own switch on
  the host, `runner browser on`. The `browser-use` library was considered
  and not taken (a second agent, with its own key, on every host).
- 2026-11-09: **a turn has no step or time limit, and every engine compacts
  mid-turn** (§2). The owner asked why a bot stopped after 20 steps, and
  then for tasks that run for hours. Codex, Grok Bot and OpenClaw cap
  neither (`research/lessons-from-long-running-agents.md`): their bound is
  compaction. A turn now folds what it read at 70% of
  `min(window, 128,000)` tokens, on the OpenAI engines too, and what stops
  one that goes wrong is a guard: a model silent for 5 minutes (`stalled`)
  and the loop guard (`loop`). It reverses 2026-11-08's "a turn that runs
  out of steps fails" and the note that only Claude Code compacts.
- 2026-11-09: **goals have no limit of continuations, the bot says when one
  is done, and one that goes wrong pauses** (§4.1). It was at most 20, with
  a reviewer after every turn, and a failed or stopped turn ended it. Now
  the next turn always comes, the reviewer checks the bot's `end_goal` claim
  only, and a goal pauses (blocked, a provider limit, 3 turns with no tool,
  a spent budget, a failed or stopped turn) where the owner resumes it.
- 2026-11-09: **a goal waits out a provider limit whose end it knows, and
  goes on by itself** (§4.1). The owner had asked that a usage limit pause
  for them to resume, as Codex does; where the provider says when the limit
  ends, nothing is left for them to decide, so the goal waits for that time
  and continues. Without a time it still pauses. The same day the turns
  nobody waits on moved to a queue of their own (`bot-background-turns`,
  §8), a turn's end is decided once however often its job runs, and the
  chat shows where a turn compacted.
- 2026-11-09: **a bot saves and fixes its own skills** (§4.1, Skills), from
  Hermes Agent's learning loop. It may save one unasked after hard work
  likely to come again, is reminded once on a turn someone waits on after 8
  tool calls with no skill, and fixes a stale step with `patch_skill`. A
  skill the person wrote last it replaces or fixes only when they asked
  (`save_skill` too), and Oppenheimer's own skills never. It refines
  2026-10-31's skills, which the bot saved only when asked.
  `scripts/evals/bot-skills` measures it.
- 2026-11-09: **a bot searches every session** (§4.2, from Hermes Agent's
  session search). `sessions_list` finds a session by the words of its
  name and log, on any host and closed ones included, each session cut to
  its best 2 hits; the agents' transcripts on the hosts are not searched.
  `scripts/evals/bot-session-search` measures when a bot reaches for it.
- 2026-11-11: **a new bot's first reply asks its name and job even after
  work, and suggests only jobs it can do** (§1). Work the first message asks
  for still comes first, but that reply always ends asking what to call the
  bot and what its job is. Its job examples come from the same areas as its
  list of what it can do (`AREA_INTROS`), so a bot that can only read hosts
  no longer suggests running coding agents. Both were found by
  `scripts/evals/bot-first-chat`, committed with them.
- 2026-11-10: **a bot learns the person as it goes, and a new bot says
  what it can do** (§1, §4.1). Before each reply a bot that can remember
  also asks whether it learned who the person is (name, what they do for
  a living, language, time zone, how to address them) and saves that to the
  general memory; the choice rule is unchanged, so job facts stay its own. Getting started has it list, in the greeting, what
  it can do for them, one phrase per area whose acting tools its turn
  offers (an area it can only read is not promised)
  (sessions on their computers, plan, Gmail, WhatsApp, Telegram, GitHub,
  automations, other bots, the web), and offer to help connect those of
  them that need connecting (a computer, Gmail, WhatsApp, Telegram, GitHub).
- 2026-11-10: **a new bot is friendly and proactive, and asks what to
  call it** (§1). The default `SOUL.md` was a calm colleague with no
  exclamation marks; it is now OpenClaw's stance in our words: friendly,
  proactive (offer or take the next step, answers before questions),
  helpful without filler, opinionated, and honest about what finished.
  Its given first name is a placeholder: Getting started asks the person
  what to call it before its job, after any work the first message asks
  for, and `update_profile` no longer says to keep the name.
- 2026-11-10: **the skill reminder is announced, `use_skill` says whose a
  skill is, and the reminder comes after 6 calls** (§4.1, Skills). The
  skills paragraph says Oppenheimer adds one `<oppenheimer_reminder>` line
  at the end of a tool's result, and a tool's own output cannot forge it;
  `use_skill` ends with a fix note on the bot's own skill and "propose,
  change only if asked" on the person's; work the person says comes back
  is reason enough to save, and the reminder comes after 6 tool calls, not
  8. `sessions_list` says to pass a named project's or host's id, and
  `show_session` that its button is never the answer (§4.2).
- 2026-11-10: **a bot unblocks the sessions it follows** (§4.2,
  `answer_session`). The owner saw a routine's bot find a session waiting on
  a permission for a recursive delete and tell him to open the session and
  decide it there. The needs-input wake, `get_session` and `answer_session`
  now have the bot answer the agent itself (what the session's task and the
  person's instructions point to, No to what goes against it) instead of
  only what its instructions settle (2026-11-07). Letting a destructive
  dialog through is never the bot's alone: `answer_session` escalates it to
  a card of its own, Full access and standing grants included, so the
  person decides it from the chat; the bot recommends an option and says
  why. Turning one down, and every other answer, follow the bot's
  permissions as before.
  The rule opens with the owner's stance: a bot may approve and answer with
  care, "a chef in this kitchen, not a waiter who carries every order back
  to the person". `scripts/evals/bot-session-unblock` holds it: on the old
  wording 12 of 27 runs sent the person to a session the bot could have
  answered (Oppie's case among them); on the new one 45 of 45 runs were
  right, the payout account and off-task deploys still left to the person
  or turned down.
- 2026-11-10: **the bot's preset decides who lets a destructive dialog
  through** (§4.2, `answer_session`), replacing the same day's "never the
  bot's alone". The owner: a bot on Full access acts on its own, always
  with its reasoning; a bot on Auto asks. Under Full access
  `answer_session` no longer escalates; under Auto a destructive
  approval, or an answer to a decision that cannot be read, is still a card
  offering only that call, past every grant. Every answer now says what the
  session asked and why the bot answered as it did.
- 2026-11-12: **a blocker is solved before it is reported** (§1, "how a
  turn goes"; `bot-routines.md` §4). Oppie's half-hourly Sentry check
  answered "the designated session is still closed" for hours, until the
  owner asked "if the session is closed create a new one, no?". The
  2026-11-08 routes covered a failed step; a blocker the bot met again on
  every run was read as a reason to skip the run. Now the prompt says a
  blocker is the bot's to solve by a way round that makes sense (same
  purpose, within its permissions and instructions, never around a "no"),
  and that the same blocker is never reported twice; the note that opens a
  routine's or a loop's run says it again, because the system prompt alone
  lost to a chat full of the bot's own "still closed".
  `scripts/evals/bot-blocked-run` holds it: on the old wording the
  screenshot's case reported the blocker again in 3 of 3 runs; on the new
  one the five cases that have a way round or a rule to respect were right
  in 25 of 25 runs: a new session for a closed one, the open one used, the
  bot told to use only that session starting none and saying so, a
  routine that names an offline host never moved to another. Open: told
  once and still blocked, the bot calls `nothing_to_report` and writes the
  blocker again (0 of 5); wording did not make that turn silent, so it has
  to be enforced where the turn is stored.
- 2026-11-13: **a quiet turn keeps no message, in code**
  (`bot-routines.md` §6, "Quiet turns"). The case left open the day
  before: a turn that ends on `nothing_to_report` keeps none of the bot's
  words, written before the call or after it, so a bot with no way round
  and its person already told no longer says the blocker on every run.
  Measured with `pnpm eval:bot-blocked-run`, scored on what the chat
  keeps: 30 of 30 runs right, that case 5 of 5.
- 2026-11-13: **a new bot's welcome is short and warm, a first task is
  just done, and a name that is a project says what it is for** (§1).
  The owner found the welcome too long (a list of ten things it could do,
  an offer to connect five services, three job examples) and a bot that
  did the task asked of it and then asked its name. 2026-11-11's "always
  end that same reply with the name and job questions" is gone: work the
  first message asks for is done like any other request, ending at most
  with one line offering to make it the bot's job. The welcome is three to
  five sentences, no list: its name question, two or three things it can
  do, one or two job examples; the offer to connect waits for the job it
  needs. A bot named "Zengue Jewels" after the owner's project offered
  only jobs on another project its general memory named: it now checks
  `list_projects` when given a name or a job and tailors the examples to
  the project that matches, never to one only its memory mentions. Every
  turn's "How a turn goes" also asks for kindness without filler (greet
  back, thank, share a win, say what went wrong gently).
  `pnpm eval:bot-first-chat`: 17 of 18 runs right, every case passing.
- 2026-11-15: **a failed step is looked at from what it was for, and a
  session that failed on a host the bot chose is started on another** (§1,
  the `failed` wake). The owner saw Telegram stop at "Claude Code on New
  host isn't signed in… then I can retry" with other hosts online, and asked
  for bots that zoom out when the straight path fails rather than a rule
  for sessions. "How a turn goes" now has the bot list the other ways it
  has to the same end, check which can work now, take the best, and never
  end on "I can retry" while one is untried; a route is taken only if it
  changes the cause, so a missing branch is not carried to another host.
  The `failed` wake starts the bot's own task on another capable host
  instead of offering to (its approval level still decides whether that
  asks first), never off a host the person named, where it names the hosts
  that could run it and asks. `sessions_start`'s failure answer, and the prompt's "Cloud
  sessions" bullet, now send the bot to another host with the CLI before
  saying what to sign in (`list_hosts` shows it installed, not signed in). `pnpm eval:bot-blocked-run` gained three
  cases: before, `failed-not-signed-in` was 0 of 3; after, every case
  passes, 27 of 27 runs.
- 2026-11-15: **the owner's read of the prompt, with what Meta Muse,
  ChatGPT, Grok Bot, Claude Code and OpenAI's dots do** (§1, §4.1). The
  owner read `bot-prompt.policy.ts` and asked for bots that sound like a
  teammate and say less, with fewer and looser rules; the other assistants'
  prompts, read from public sources, gave the rest. The bot opens as a
  teammate there to get work done. A new bot greets by the time of day,
  suggests a name of its own, says in general terms what it can do, and
  ends a first task with one line that it has no name yet; setup looks
  before it asks, one question at a time. New bots take a physicist's name
  at random. "How a turn goes" leads with the outcome, reads the person,
  is proactive and ends on a plain next step rather than "Want me to…?".
  "When something fails" is four lines in Claude Code's manner (find the
  cause, another way imaginatively, keep going, the limits real incidents
  earned) in place of a page of cases. "Check before you report" says what
  was checked apart from what is believed. Memory keeps a preference as a
  standing rule (profile) with its reason, skips what is short-lived or
  sensitive, says it remembered only after it did, and a session's task
  carries the person's limits and preferences. Two rules join the ones no
  instruction overrides: a yes covers exactly what the person saw, and a
  message to someone else shares only what they need. A terminal is the
  bot's to look around a host with. `notify` and a routine's run speak only
  for what the person asked to hear, what needs them, or what is new and
  worth interrupting them for. Evals: `bot-first-chat` 2/18 before (new
  cases), 17/18 after; `bot-memory` 99/100; `bot-blocked-run` 30/30.
- 2026-11-20: **the composer suggests your next message** (from Claude
  Code's prompt suggestions). After a turn ends, with the box empty, the
  bot's own model, with no tools, guesses the person's next message from
  the end of the chat (`GET /bots/:id/suggestion`, the prompt
  `core/job-suggestion.md`); the composer shows it as the placeholder and Tab
  writes it into the box, never sends it. One guess per message of the
  bot's, kept a day in the cache; the model answers NONE when there is no
  clear next step, and a failure shows nothing. It is spend on the owner's
  key like the summary, recorded as the `suggestion` purpose in `/usage`.
  It never claims the person did something outside the chat and never
  suggests an irreversible step the bot did not propose. Eval
  `bot-suggestion`: 47/48 on Opus 5.5; 33/48 on Haiku 5.5, which can answer
  a preference question for the person with made-up details.
- 2026-11-21: **a bot texts like a person on WhatsApp and Telegram** (§1).
  A bot on a phone read like a help desk: it quoted the owner's words back
  ("I got your 'Hello?'"), said how a voice note reached it, and listed what
  it can and cannot do, down to how many days messages are kept. The turn's
  channel line (`core/turn-context.md`) is followed, on WhatsApp and Telegram alike, by one shared fragment, `on-a-phone`, that asks for
  a friend's texting voice in the owner's language and register, an emoji
  when it fits, an answer to what they meant, never their words echoed or the
  way their message arrived, and no capabilities, machinery or limits unless
  asked. A new bot's `SOUL.md` says the same in one line under Vibe; an
  existing bot's soul is its own and is left as it is.
- 2026-11-24: **a bot turns a host's switches on when asked** (§4.2, "The
  host's switches"). The owner said "do it yourself" to a bot that told them
  to run `runner browser on`, and did not want that guardrail.
  `set_host_settings` writes the browser, screen and exec switches the
  `runner` commands write, on the owner's own turns only, one card per call
  under Approve for me.
- 2026-11-25: **three levels, and Approve for me is a reviewer** (§5). The
  owner asked for the bots to have an auto mode and a "dangerously skip
  permissions" mode, after the research in `research/auto-mode.md`, and
  chose three levels: Ask, Auto with the reviewer, and skip. The levels are
  the sessions' own: what was Approve for me is Ask for approval (stored
  bots moved, unchanged), Approve for me is the reviewer, and Full access no
  longer raises the cards it kept (trashing mail, archiving a project, a
  session at full access). Sending and scheduling mail still ask, since
  they run only from their card.
- 2026-11-27: **Approve for me is called Auto** (§5). The owner asked for
  the shorter name. Only the words change, in the bots' approval chip and
  the sessions' permission chip alike: the stored value is still `auto`,
  and what the level does is unchanged.
- 2026-11-28: **a bot hands the heavy work off and tidies up after it**
  (§2, "Working on code through sessions"; §4.2's `close_session`). The
  owner wants a bot's own context kept for the conversation, and its
  finished sessions out of the sidebar. A bot now sends heavy reading (a
  whole repository, long logs, what its own tools cannot read) to a session
  and several separate lookups to `delegate`, asking each for a short
  report, and `delegate` is also for one lookup that would bring back far
  more than its answer. A session it started that finished is closed once
  nothing is left to come back to, and kept, with the reason said, while a
  pull request in review, unpushed work or a likely follow-up hangs on it;
  until now only a failed one was closed. A bot may close only a session it
  started itself: another bot's is now refused too. `pnpm eval:bot-session-housekeeping`.
- 2026-11-28: **an urgent notice reaches the owner where they already talk
  to the bot** (§4, `notify`). `notify` takes `urgent`; the bot's Settings
  choose one channel for those (Telegram, WhatsApp or Slack, only where
  this bot answers the owner), off by default. The line goes to the
  owner's own chat there as well as the Inbox. From dots, which chooses
  where to reach its owner, and Linq's rule against lines used only for
  alerts (`../../research/lessons-from-linq-and-dots-texting.md`).
- 2026-12-03: **Gemini is a sixth provider** (`gemini`), on a workspace's
  Gemini API key, stored like OpenAI's (§2). A Google AI Pro or Ultra plan
  pays for a paid key with its monthly API credits; the plan itself cannot
  be signed in to here, since Google approves that sign-in one app at a
  time and has not opened it to others yet. The engine is the
  OpenAI one in Chat Completions mode, since Google's OpenAI-compatible
  endpoint serves no Responses API: a turn sends no `prompt_cache_key`, and
  a tool's images reach the model as their words only. The thought
  signature Gemini puts on a tool call is carried back on that call in the
  turn's next request, which Gemini refuses without it. It offers Gemini 4
  Neon (the default), Gemini 4 Carbon, Gemini 4 Hydrogen and Gemini 3.8
  Flash, all on a paid key, medium by default: Neon and Hydrogen low to
  extra high, Carbon and Flash low to high, as Google's
  `reasoning_effort` table allows. Gemini 4 Argon is not offered: Google
  retires it on 2026-12-15 and sends its requests to Carbon. It comes after Grok and before GLM in the fallback
  order.
- 2026-12-03: **a turn folds at 70% of its model's window, up to 400,000
  tokens** (§2). The owner runs bots on 1M models, where 70% of
  `min(window, 128,000)` folded a turn at about 90,000, 9% of the window,
  so long turns lost detail at every fold. The cap is now where Claude
  Code's own default folds on a 1M model; a model of unknown window folds
  within the smallest a provider offers (200,000), and the catalog carries
  the published window of the models whose engine cannot report one, by
  provider (GPT-6.2 Sol 922,000 on the API and 500,000 on a ChatGPT
  sign-in, Grok 4.7 500,000, GLM-5.4 and 5.3 1M, Gemini 4 Neon and 3.8
  Flash 1,048,576). Replaces
  2026-11-09's 128,000 cap.
- 2026-12-14: **DeepSeek is a seventh provider** (`deepseek`), on a
  workspace's DeepSeek API key, stored like GLM's (§2). DeepSeek released
  V4.1 Flash 1214 that day and the owner asked for it on the bots. The
  engine is the Claude one, through DeepSeek's Anthropic-compatible
  endpoint (`api.deepseek.com/anthropic`), as GLM's is through z.ai's:
  that endpoint is the one DeepSeek documents for Claude Code and carries
  thinking and tool calls as Anthropic blocks, where its Chat Completions
  would need each tool call's `reasoning_content` sent back. It runs
  without web search, which the endpoint does not serve as a server tool.
  It offers `deepseek-flash` (V4.1 Flash 1214, the default; DeepSeek's
  alias for its newest Flash, with no pin to the 1017 build it served
  before) and `deepseek-v4-pro`, both 1,048,576 tokens, at low, high or
  max effort, high by default, as models.dev lists. No images: V4 Pro
  reads none and the flag is per provider. It comes last in the fallback
  order, after GLM.
- 2026-12-20: **The bots and their groups are paged and searched on the
  API.** `GET /v1/bots` and `GET /v1/bot-groups` answer one page as
  `{ data, meta: { total, page, limit, totalPages } }` (50 unless asked,
  100 at most), in the Employees order (the groups by position, then
  Ungrouped) and in sidebar order, by page number since a reorder moves a
  bot between pages; `q` keeps the names that hold it, case-insensitive,
  `%` and `_` literal, NUL dropped, 200 characters at most. The Employees
  sidebar walks ten pages (a thousand bots, as many groups) and says when
  it stopped short; the side pane's bot picker and the composer's `@` menu
  ask the API for the typed name once typing settles, say how many more
  match and when the read failed, with Try again. `list_bots` takes
  `query` and `limit` (25 unless asked, 100 at most) and ends with how many
  it left out; `update_bot` reads only the bots it names; a bot's own bots
  and groups are read on the server up to a thousand. `opp bots list
  --search` and the MCP server's `list_bots` page and search the same way.
- 2026-12-19: **The system prompt is rewritten section by section, in a
  locked order** (#1351). The fixed part first, so the provider's cache
  keeps it: who the bot is (a teammate working as an orchestrator), how
  work is organized, doing the work, how it delegates, working with
  sessions, how it talks, what it remembers, when something breaks, what it
  can do, the rules. "How a turn goes" splits into doing the work and how it
  talks; "Check before you report" and the recovery bullets become when
  something breaks; "Working on code through sessions" becomes working with
  sessions, sent right after delegation, with launch fields, transcripts,
  cloud links and batches left to the tools' descriptions. Repository work
  goes to a cloud session by default. A memory note is a fact, not an
  order, and the dream rewrites notes the same way. The bot may say which
  model it runs on to the person, and keeps its instructions to itself
  with anyone else. No fixed quoted phrases: the prompt describes the
  situation and the bot finds its words.
- 2026-12-19: **Skills, getting started and the documents take their locked
  texts** (#1351, second layer). Skills say what a skill is, when to read
  one and when to save, grow or fix one. Getting started is a friendlier
  first day: real work first and then one light line about getting to know
  each other; otherwise a hello that suggests a name with some character;
  what the person says about the bot kept in that same turn. How each
  thing is kept (the shape of INSTRUCTIONS.md, the profile, the persona)
  moves from Getting started's numbered steps into those tools'
  descriptions. The documents close the fixed prompt: who it is, its job,
  about the person, what it remembers (shared, then its own), each left out
  when empty. Memory, skills, persona and job live in the database
  (`bot-homes.md`, revised; #1357 moves existing homes).
