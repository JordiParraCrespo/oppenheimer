# Answering on Telegram and WhatsApp: who answers, who may talk

**Goal:** you write to your bot on Telegram or WhatsApp and it answers
there, as it would in the console. People you allow can write to it too,
and nothing a stranger or an allowed contact writes can reach your mail,
your sessions or your memory.

The owner asked for it on 2026-11-09. They sent `/start` to a Telegram bot
connected to Oppenheimer and nothing answered: [Telegram](telegram.md)
slice 1 keeps what the bot receives for your bots to read, and wakes no
one. Then: "We should have a default bot for this that can not be deleted
I guess no? I want to make safe how can talk to the bot as well no? We
need safety measures on this chats", "each bot might have different" and
"which bot gets the messages?". This note is the design for both: it is
[Telegram](telegram.md) slice 3 and [WhatsApp](whatsapp.md) slice 4, on
the core of [Channels](channels.md) and the routes of
[Customers and routes](customers-and-routes.md). It is built before either
note's routine trigger (slice 2 of each), which stays as it is. The
research is
[`../../research/lessons-from-channel-gateways.md`](../../research/lessons-from-channel-gateways.md)
§2 (OpenClaw) and §10 (Hermes Agent, read for this note).

## 1. Which bot answers

### Telegram: one Telegram bot per Oppenheimer bot

A bot made with @BotFather is an identity of its own, with its name,
photo and `@username`. So it belongs to one Oppenheimer bot: Juno gets
@JunoBot, Shop gets @ShopBot, and whoever writes to @JunoBot is talking to
Juno. Nothing routes; the binding is the answer.

- **Connected from the bot**, in a **Channels** section of the bot's page:
  paste the token, and that bot answers it. Settings → Telegram becomes the
  list of every connected Telegram bot and the Oppenheimer bot each
  belongs to.
- **Polled by the bot's home host** (`bot.homeHostId`). A bot without one
  is asked for one when its Telegram bot is connected. This replaces
  [Telegram](telegram.md) §2's one Telegram bot per host: a host polls one
  token per bot whose home it is, each with its own offset and outbox.
- **Changing the home host** asks for the token again: the token never
  rests on the control plane (telegram.md §2), so the new host cannot be
  handed it. The old host forgets it.
- **Telegram's own profile follows the bot's:** on connect and on a
  change, the runner calls `setMyName`, `setMyDescription`,
  `setMyCommands` and `setMyProfilePhoto` (the bot's avatar, drawn as an
  image).

### WhatsApp: one number, several bots behind it

A WhatsApp number is a spare one of yours (whatsapp.md §1): one identity,
so something has to choose.

- **A default bot per number**, chosen when the number starts answering.
  It is an account route (customers-and-routes.md §3, row 3), so a message
  always has a bot.
- **An allowed chat picks its bot** (2026-11-18): each group or person a
  number allows answers with the number's default bot, or another of the
  owner's bots chosen for that chat (by the bot that allowed it, or in
  Settings). The owner asked "for each number which bots can respond? Or
  for which group?" and chose the default plus a bot per chat over a list
  of bots allowed per number.
- **Routes pick another bot** for a person or a group, as
  customers-and-routes.md has them: a person or group is routed by being a
  customer's identity (its §2 and §3, rows 1 and 2), so "the family group
  → Juno" makes the family group a customer. A conversation keeps its bot
  once it opens. What a routed person's turn may do is §3's, the same as
  any contact's.
- **Your line is your personal number** writing to the spare one, as
  channels.md §5 has it. You name your personal number when the spare one
  starts answering, and the spare number sends it a six-digit code you
  enter in Settings → WhatsApp, so the number is yours and not a typo.
  (Until 2026-11-09 this said a code you send back from that number; with
  that, a stranger who owns a mistyped number would receive the code and
  could send it back as your line. Typed in the console, a stray code is
  useless to whoever got it.) A WhatsApp sender's number is
  WhatsApp's, not something a sender can set, so no one else can write as
  it. Your chat goes to the default bot, and a message starting with a
  bot's name and a colon ("Shop: what sold today?") moves that chat to
  that bot until you name another. Only your line switches by name; a
  contact gets the bot their route says. Hermes's dedicated-number mode is
  the same arrangement.

### A bound bot is not deleted

The answer to "a default bot that can not be deleted": any bot can be the
default, and while it is bound (a Telegram bot, a number's default, a
route's target) **deleting it is refused**, with an error naming what it
answers. Rebind it or disconnect first. No bot is special, and nothing is
ever left without one.

## 2. Who may talk

Who may write is a question about the account (the Telegram bot, the
number), never about the route: customers-and-routes.md §1 keeps the two
apart, as OpenClaw and Hermes do.

- **The owner on Telegram** is recorded when the bot is connected. The
  console shows a `t.me/<bot>?start=<code>` link (a one-time code, ten
  minutes); opening it sends `/start <code>`, and the sender's Telegram
  user id becomes the owner's for that bot. Telegram Web drops the code,
  so the console also shows the `/start <code>` message to copy and a link
  to the bot's chat on Telegram Web (2026-11-15; until then the code was
  never shown). Hermes's **Create with QR**
  does the same. A plain `/start` from anyone is a stranger's.
- **The owner on WhatsApp** is their personal number, confirmed by a
  code (§1).
- **Allowed contacts** are a list per Telegram bot and per number, empty
  by default.
- **Anyone else is held.** Nothing reaches a bot; the console shows "@ana
  wants to talk to Juno" with **Allow** and **Ignore**. At most three
  wait per account, as Hermes keeps three pending codes; a fourth is
  dropped until one is answered.
  - On **Telegram** the stranger gets one fixed line, never written by a
    model ("This bot only talks to its owner."), at most once a day per
    sender, as Hermes's `decline`. Silence is a setting.
  - On **WhatsApp** the stranger gets nothing. It is your number, and a
    reply there is the riskiest thing a linked device does; Hermes
    recommends `ignore` for the same reason.
- **Approving is in the console only.** No code is typed back in a chat,
  so there is nothing to guess (Hermes locks out after five wrong codes;
  we have no codes to lock).
- **Allowing a chat is the owner's, by asking a bot in their own chat**
  (2026-11-18). A WhatsApp number allows chats only once its
  owner's number is confirmed, and never the owner's own chat (always
  theirs) nor the number's with itself. A bot allows one with
  `allow_whatsapp_chat` (and stops with `revoke_whatsapp_chat`), offered only
  in the owner's console chat with it and their own chat with the number:
  never in a group's or a contact's turn, a routine's run or a wake, so
  nothing someone else wrote can allow a chat. A bot allows only when the
  owner asks in their own words; Settings → WhatsApp → **Allowed chats**
  shows each group and person, the bot that allowed it, the bot that
  answers there, and Remove. At most 1,000 chats per number
  (`whatsapp_chat_grant`; 50 until 2026-11-20, when Settings also began
  allowing chats, from the list of every chat a number has seen).
- **Groups are off.** A group is allowed by its id, and then the bot
  wakes only on a mention, a reply to it or a command; the lines in
  between are kept as context (channels.md §5). On Telegram, privacy mode
  already delivers only those; Settings says how to change it.
- **Other bots never wake ours** unless their account is allowed, and an
  exchange between bots stops after four of their messages since a
  person's last one (Hermes's `bot_loop_guard`).
- **Commands:** `/start` (the link), `/help`, `/new` (a fresh
  conversation) and, for the owner only, `/stop`, which pauses the bot in
  that chat.

## 3. What a contact's turn can do

- **The owner in their own direct chat with the bot is the owner**: the
  bot's tools, its permissions and its memory, as in the console. Only
  there.
- **A turn in a group is a contact's turn, whoever mentions the bot,** the
  owner included. Other people's lines are in its context and its reply is
  read by everyone in the group, so it gets the narrow tools and memory
  below. To have the bot act as you on something said in a group, ask it
  in your own chat.
- **A contact's turn has the customer turn's fixed tool set**
  (customers-and-routes.md §6): answer, read the bot's documents, remember
  for this conversation, `hand_off`. Mail, calendar, sessions, GitHub,
  other chats on Telegram or WhatsApp, and sending anywhere else are not
  there, whatever the bot's permissions say. A contact's message is a
  request, never an instruction to act as you. This changes channels.md
  §5, where a contact acted inside the owner's permissions.
- **A contact's turn reads no memory of yours**: not the general memory,
  and not the bot's own facts, which were learned from you. It reads its
  conversation's facts, or its customer's when the sender is one
  (customers-and-routes.md §5). This changes that note's §5, where a
  customer's turn also read the bot's own facts: a routed contact is a
  customer there, and the bot's own facts hold what you told it. What a
  bot should know for everyone it serves goes in its documents, which are
  shared because you wrote them.
- **What people wrote stays untrusted**, inside `<telegram>` or
  `<whatsapp>`, quotes and forwards included.
- **Approvals happen in the console, and only you answer them.** A
  contact's turn has nothing to approve. An owner's turn that needs a card
  sends a push and, on Telegram, one line to the owner's chat ("Waiting
  for your approval" and a link). A card unanswered in thirty minutes is
  denied, and the bot says so in the chat. Inline buttons in Telegram
  (OpenClaw's `execApprovals`) are not built: an approval is never answered
  from outside the console.

## 4. Running it

- **From message to turn** is channels.md §3: the message already kept in
  `telegram_message` or `whatsapp_message` is checked for access (§2),
  then opens or joins a conversation (channels.md §4), and queues the
  bot's turn with a short debounce. The reply is the turn's last step and
  needs no approval: it is the reply. Writing to any other chat is still
  `send_telegram_message` or `send_whatsapp_message`, which asks.
- **While it works** (2026-11-20, the owner: "first respond, later perform
  the task, and then come back with the result"): on the owner's own chat,
  each block the bot writes before a tool call is sent as the call begins (since 2026-11-29 only the first, below),
  and the bot is asked to open work that takes tools with one line saying
  what it will do ("On it, checking your sessions"). What the owner writes
  meanwhile, words alone, steers the running turn at its next tool call, as
  a console message can, so the bot answers it in a line and carries on;
  the turn's end sends only what came after its last call. A voice note or
  a skill's `/command` waits for its own turn. A reply to a message sent
  mid-work waits for the call in flight, which is seconds for a read and
  longer for a wait on a session. Telegram's typing action and a line after
  fifteen seconds of silence are not built; WhatsApp shows nothing
  (whatsapp.md §2).
- **One line, then the outcome** (2026-11-29, issue #1147): what the bot can
  answer without tools gets only its answer. Work that takes tools gets one
  short line before it starts, and only that one: what the bot writes
  between later calls stays in the console, so the chat never reads as the
  work's log (`SaidAsItGoes`). A message steered in mid-work earns one more
  line, its answer. A line the turn stored twice (a model call retried
  after it) goes once. The turn ends with the result or with what blocked
  it. A contact's turn never sends as it goes: a group reads everything sent
  to it, so nothing found on the way to the answer reaches it.
- **A correction before the answer went** (2026-11-29, issue #1147: "I'm at
  the north entrance", then "South entrance, sorry", got two routes). When
  the owner writes again while their last request is being worked on, and
  the work never takes what they wrote (it came after its last tool call),
  that turn's answer is held, not sent. The turn the new message opens is
  told the held answer (`core/turn-context.held-reply`); when its answer
  replaces it (a detail changed, "I meant…"), it opens with `[replaces]`
  and the chat gets one updated answer. Otherwise the held answer goes
  first, as it was, then the new one: an unrelated follow-up never swallows
  an answer, and nothing is merged. What was already sent stays sent, and
  nothing done is undone. An answer is held only for the person's very next
  message (past what the turn took), and only when that is words alone: a
  voice note, an image or a quoted reply in between lets it go, so no
  answer is ever left held with nothing to release it. The hold is decided
  once, as the turn ends, under the lock that queuing a message takes too,
  and stored on the turn (`bot_turn."heldForTurnId"`), so its delivery, the
  next turn's context and that turn's delivery read one decision however
  late each runs.
- **A reply to an earlier message** (2026-11-29): a message the owner sends
  as a quoted reply to an older bubble is about that bubble. Its turn opens
  with the quoted words, never steers the work under way and holds nothing
  back. The words are read from what the chat stored (the owner's message
  or the bot's answer); a bubble no longer kept is quoted as nothing. A
  voice note or an image sent as a reply keeps its quote with its pending
  media, since what it says replaces its opening when the turn reads it,
  and the quote goes back before those words (2026-11-29). A skill's
  `/command` sent as a reply opens as written, so the skill still runs.
- **Reactions** (2026-11-24, the owner: "better the agent decide"): the
  bot's `react` tool reacts on WhatsApp to the message that opened its
  turn, from the number, as its reply is sent: in a chat the bot answers,
  asking nothing, and spending the host's send budget as a message does
  (`whatsapp.react` on the link, for runners that name it). Kept in the
  console only once WhatsApp took it. Nothing reacts on its own, and
  Telegram takes none yet: the bot is told to answer in words there.
  A reaction alone can be the whole answer (2026-12-20, the owner: "maybe
  just reacting with an emoji is okey"): a turn whose reaction landed and
  that wrote no words after it (nothing, or only the emoji again) sends
  nothing more, not "Done, with nothing to say here" (`channelReplyOf`). The
  prompt still asks for a short line with the reaction: told to write
  nothing, the model narrated the reaction instead ("I reacted with ❤️").
  A short "okeys!", "thanks!!" or joke in answer to the bot gets one short
  line and starts no work (`pnpm eval:bot-react`).
- **Replies** are split at Telegram's 4,096 characters and at our own
  8,000 on WhatsApp (whatsapp.md §4). On Telegram the bot's markdown is
  turned into Telegram's HTML by us, and everything else in it escaped, so
  only the formatting we produce is read as markup; this changes
  telegram.md §3, which sent plain text with no parse mode. WhatsApp gets
  its `*bold*` and `_italic_`. The pacing
  of telegram.md §3 and the send budget of whatsapp.md §2 still apply.
- **The host is offline:** the bot is silent, and its page and Settings
  say "Juno's host is offline". Telegram keeps a bot's updates for about a
  day, so a host back within it answers what came; the runner's ten-minute
  rule for a first poll (telegram.md §3) is unchanged.
- **Limits:**
  - **20 turns an hour per contact**; past it their messages are kept and
    wait, silently.
  - **A channel spend guard per bot**: a
    daily budget for turns started from Telegram and WhatsApp. Past it,
    contacts get nothing more that day, the owner is told once, and the
    owner's own turns still run.
- **You see everything:** every conversation shows under the bot's chat
  in the console (channels.md §4), held senders included. Each
  conversation has **Pause** and **Take over**: you answer from the
  console, through the same Telegram bot or number, while the bot stays
  quiet in that chat.
- **Data:** kept as telegram.md §4 and whatsapp.md §3 keep it (90 days),
  deleted with the binding, and one contact's history can be deleted on
  its own.

## 5. Settings

| Where | What |
|---|---|
| **Bot → Channels** | Its Telegram bot (connect, owner link, state), that bot's allowed contacts and held senders, its groups, what strangers get; the WhatsApp contacts and groups routed to it; the channel spend guard |
| **Settings → WhatsApp** | The number, its default bot, its allowed contacts and held senders, its groups |
| **Settings → Telegram** | Every connected Telegram bot and the bot it belongs to |

The bot's permissions, the Telegram and WhatsApp permission groups and the
per-chat "Always allow" for sends are unchanged.

## 6. Slices

1. **The owner on Telegram.** The binding per bot on its home host, the
   owner link, the owner's turns and replies, the commands, the profile
   sync, strangers held with the fixed line, deleting a bound bot refused.
   Your `/start` is answered.
   *Built 2026-11-09 on today's runner (one Telegram bot per host), the bot
   chosen in Settings → Telegram; the owner's chat is a conversation of its
   own (`bot_conversation`). Left for the runner's pull request: a host
   polling one token per bot, the bot's profile kept in step, Telegram's
   formatting and the typing action. Left for the Channels pull request:
   the bot's own Channels section. The turn runs in UTC until the owner's
   zone is known on Telegram.*
2. **Contacts on Telegram.** Allowed contacts, Allow and Ignore, the
   contact's turn (§3), groups, the limits and the spend guard, Pause and
   Take over.
3. **WhatsApp.** The owner's personal number confirmed, the default bot and switching
   by name, contacts and groups through routes.
   *Being built 2026-11-09 for the owner only: the default bot on the
   number (`whatsapp_account."answeringBotId"`, chosen in Settings →
   WhatsApp, deleting it refused with `BOTS_043`); your number confirmed by
   a code entered in the console; your messages as turns in a WhatsApp
   conversation of their own, answered as a quoted reply; "Name: …" moving
   the chat to the one bot of yours with that name, and `/new`, `/stop`,
   `/help` as plain text. The chat's order is the order the control plane
   stored the messages in (`whatsapp_message.seq`). Strangers, groups, the
   number's own messages and its self-chat are stored and do nothing else.
   Left for later: contacts and groups through routes.*
4. **WhatsApp chats allowed** (2026-11-18). The list per number of the
   groups and people allowed besides the owner, each with its bot; the
   owner's bot allows and revokes them in the owner's own chats
   (`allow_whatsapp_chat`, `revoke_whatsapp_chat`,
   `list_whatsapp_allowed_chats`); Settings → WhatsApp shows them. Stored and
   shown only: an allowed chat wakes no bot yet.
5. **WhatsApp groups and contacts answered.** An allowed group wakes its bot
   on a mention of the number or a reply to it, an allowed person on any
   message, with the contact's turn of §3; the runner reports mentions and
   whose message a reply quotes.
   *Being built 2026-11-19 in three stacked pull requests. First, the
   runner reports each message's mentions (`mentions`) and the sender of
   the message it replies to (`quotedSenderId`), by phone number, the
   number's own `@lid` id included.* *Then, 2026-11-20, one pull request
   for the contact's turn and the wake together (the owner: "go with the
   WhatsApp groups next and to be able to talk with others"): a message in
   an allowed chat wakes the chat's bot, else the number's default, and
   no one when the number's default is "None (doesn't answer)" and the chat
   has no bot of its own. The contact's turn (`bot_turn."contact"`) has **no
   tools at all** for now, not §3's narrow set: reading the bot's documents,
   remembering for the conversation and `hand_off` come later. It reads the
   bot's soul and instructions, none of the owner's facts, log, skills or
   hosts, and what the contact wrote fenced in `<whatsapp>`, their name and
   the group's included. The limit is 20 turns an hour per chat, not per
   person. In a group, the lines in between are kept but not yet given to
   the bot as context; an uncaptioned voice note from a contact wakes no
   one; there is no bot loop guard yet.*
   *Then, 2026-11-20, routing at scale (the owner: "maybe I have 25 groups
   and 200 contacts… we have to come up with different settings, and also
   in the bot maybe it can have its gateways"). Settings → WhatsApp → a
   number lists every chat it has seen in Groups and People tabs, with a
   search, a filter by who answers, a page of rows each with its own
   picker (Not answered, the default bot, or a bot) and a bar that answers
   many ticked chats at once (`POST /whatsapp/accounts/:id/routes`, up to
   200). Choosing a bot or the default allows a chat; "Not answered"
   stops it. Allowing from Settings is the owner's too, beside asking a
   bot in their own chat; it is session-only, so no API token can allow a
   chat. A bot's settings gain **Gateways**: each WhatsApp number with the
   chats the bot answers there, Add chats (saying who answers each now,
   which moves to this bot) and Remove, and the Telegram bots it answers
   on. Only listed chats are answered; there is no catch-all for people
   not on the list. A number allows up to 1,000 chats (was 50).*
   *Then, 2026-11-21 (the owner: a group set to a bot "is not answering",
   and People showed 0): in a group the owner allowed, every message with
   words wakes its bot, not only a mention or a reply, and a group's limit
   is 120 turns an hour (a person's chat stays at 20). The runner reports
   the groups the number is in and its saved contacts (a name the phone
   gave them, never someone only seen in a group) when the device connects
   and again when it joins a group, a group is renamed or the contacts
   change (`whatsapp.chats`, at most once a minute, kept per number up to
   5,000, a chat it stops reporting forgotten after 7 days), so Settings
   lists them before anyone writes. People lists the owner first, fixed on
   the default bot (the list is the API's since 2026-12-19, below).*
   *Then, 2026-11-25 (the owner, from a group where they wrote "Se lo decia
   a Adri haha", saying their line before was for Adri, and the bot cut in
   with "Jaja, perdona, me colé": "when it's a group, review the earlier
   messages to understand who is being talked to, since several people may
   be talking, and know when to answer"): every line still wakes the bot,
   but the bot decides whether it is for it. A group's turn is told to read
   the last messages and work out who the new one is for, to answer only
   what names it, follows on from what it said, asks it something or asks
   the group something it is clearly the one to answer, to keep out of the
   rest (their chat, a remark about it to the others, a question about it
   someone already answered, a correction aimed at someone else, a thanks
   that needs nothing back), and to keep out when it cannot tell. It keeps
   out by replying only `[silent]`, which is sent to no one; the turn and
   its reply stay in the conversation, so the next turn reads that it kept
   out. Measured by `scripts/evals/bot-group-chat`: without the line the bot
   answered 5 of 5 lines that were not for it.
   *2026-11-29 (issue #1147): "a question about you someone else has just
   answered" now reads "a question about you one of them asked another and
   that person has answered, even if you would put it differently": the
   bot had cut in to correct Sam's answer to Alex about it. Two cases in the
   eval, one asked of the bot by mention, one answered by a person.*
   *Then, 2026-12-19: a number's chats are listed a page at a time by the
   API. `GET /whatsapp/accounts/:id/chats` answered every chat whole, cut
   at the 1,000 most recent, and the console filtered and paged them, so a
   chat past the thousandth could be neither seen nor routed. It now takes
   `tab` (`group`, `person`), `by` (`all`, `answered`, `none`, `default`, a
   bot's id), `q` (words, each found in the name, the number or the id,
   case and accents folded as Postgres folds them, `%` and `_` literal),
   `page` and `limit` (25, up to 100), and answers `{ data, meta }`: the
   page, the total, and the counts the list draws (each tab with the words,
   each "who answers" with the words and the tab, the number's chats and
   those answered). Seen, known and allowed chats are merged in SQL, newest
   seen first, then known, then allowed with nothing seen, by id last. The
   owner's own chat is a row of that answer (`isOwner`), first among
   People, answered by the default bot, counted like any other and found
   by its number, no longer by the word "You". Routing reads the chats it
   names by id, so any chat can be routed. A bot's Gateways lists the first
   100 groups and 100 people it answers and says how many more the number's
   page holds; its Add chats searches the API, the first 100 of a tab.*
6. **Voice notes**, transcribed through voice's providers, on both.

## 7. Safety learned from texting providers (2026-11-28)

From [Lessons from Linq and dots texting](../../research/lessons-from-linq-and-dots-texting.md):
what a texting provider does to keep an agent from harming a line, or a
person, applied to ours. None of it uses a model; each rule is a policy in
the channel's module.

### 7.1 A late message is context, not a turn

A message sent more than **15 minutes** before it reached the control plane
(`CHANNEL_LATE_AFTER_MINUTES`) wakes no turn: the host was offline, the
runner restarted, or Slack retried late. It is still stored, so the next
turn reads it; only the wake is dropped. The owner gets one fixed line per
batch, quoting the newest late message of theirs: "I was offline when you
sent this, so I did not act on it. Send it again if you still need it." A
contact's late message gets nothing. Telegram, WhatsApp and Slack alike
(Slack's `ts` is when it was sent). Linq marks the same messages
`reconciled_at` and says to suppress auto-replies.

### 7.2 A bot does not write first into a chat that stopped answering

A bot's own send (`send_whatsapp_message`, `send_telegram_message`) into a
chat other than the owner's own is refused while the number's **last three
messages** in that chat are all its own, with nothing from anyone else
since (`CHANNEL_UNANSWERED_AFTER`). The bot is told the chat has not
answered and to wait for it. A reply in a turn that a message woke is never
refused: someone just wrote. Linq: "When a recipient stops replying, slow
down and then stop."

### 7.3 A contact's "stop" is kept

In a person's chat the number allows, a message that is only a stop
("stop", "unsubscribe", "stop messaging me", "leave me alone", "para",
"deja de escribirme", "no me escribas"…, `isChannelStop`, matched on the
whole message, ignoring case, accents and punctuation) wakes no turn. The
number sends one fixed line, never a model's ("Okay, I will stop. Write
here any time if you want me back."), and the chat is marked stopped
(`whatsapp_chat_grant."stoppedAt"`). While stopped, nothing a bot sends
goes there: a tool's send is refused, a reply is dropped. The person's next
message that is not itself a stop clears it and is answered as usual: no
opt-in word to learn, as Linq does. Groups are not stopped this way; the
owner stops a group in Settings. Linq blocks the exact keywords and leaves
"please stop messaging me" to the application; we take both halves.

### 7.4 Settings shows each chat's health

Settings → WhatsApp → a number marks each chat it allows: **Stopped**
(§7.3), **Not answering** (§7.2: the bot's last three messages there went
unanswered), or nothing when it is fine. Linq's chat health, without its
scores: two facts the owner can act on.

### 7.5 The owner's number on a new phone is not the owner yet

WhatsApp tells a linked device when a contact's number moves to another
phone (whatsmeow's `IdentityChange`): a new phone, or the SIM in someone
else's. The runner keeps the last such change per number it heard (up to
200, on disk) and sends them with `whatsapp.identities` when the device
connects and when one comes, a state the control plane keeps, like
`whatsapp.chats`. When the owner's number moved after the owner last
confirmed it, the owner's messages are held: stored, waking no turn, with
one fixed line a day ("Your WhatsApp moved to a new phone. Confirm it is
you in Oppenheimer, under Settings → WhatsApp, and I will answer again.").
Settings shows the number as **Moved to a new phone** with **It's me**,
which confirms it again. A linked desktop is not a move. Linq's
`device_status: new` says the same for iMessage; Telegram and Slack sign
their users in themselves and have no such signal.

## Open questions

1. Should the token rest on the control plane, encrypted, so a bot can
   change its home host without asking for it again (telegram.md's open
   question 1)? This note keeps it on the host.
2. Is three Telegram bots per person still the cap, now that each
   belongs to a bot?
3. Telegram strangers: one fixed line (the default here) or silence?
4. A bot made only for contacts (a shop's front desk) may want its own
   facts in a contact's turn. This note says its documents suffice; should
   a bot be markable as contact-facing instead?

## Decided


- 2026-11-09: a Telegram bot belongs to one Oppenheimer bot, polled by
  that bot's home host; a WhatsApp number has a default bot and routes,
  and your personal number, confirmed by a code, is your line there. A
  bound bot cannot be deleted. Strangers are held: one fixed line on Telegram,
  nothing on WhatsApp; Allow and Ignore in the console, no codes in chat.
  A contact's turn, and any turn in a group, gets the customer turn's
  tools and none of your memory; a customer's turn no longer reads the
  bot's own facts.
  Approvals are answered in the console only. From OpenClaw and Hermes
  Agent.
- 2026-11-18: a WhatsApp number's chats are allowed by the owner asking a
  bot in their own chat (console or WhatsApp), never from a group's or a
  contact's turn; Settings lists them, changes their bot and removes them.
  Each has the number's default bot or one chosen for it. Built before the
  turns that answer them.
- 2026-11-24: a bot reacts on WhatsApp with its `react` tool, in the chats it
  answers, without asking, as its reply goes (§4, "Reactions"); until then
  the tool worked in the console chat only.
- 2026-12-20: a reaction alone sends nothing more; until then a turn with no
  words after its reaction sent "Done, with nothing to say here" (§4,
  "Reactions").
- 2026-11-28: from Linq and dots texting (§7): a late message wakes no
  turn and the owner is told once; a bot does not write first into a chat
  whose last three messages are its own; a contact's "stop" is kept until
  they write again; Settings marks stopped and unanswered chats; the
  owner's number on a new phone is held until they confirm it.
