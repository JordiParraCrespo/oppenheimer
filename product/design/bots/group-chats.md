# Group chats with several bots

**Decided 2026-12-03; the API (slice A) and the console's screens (slice B) built.**
A group chat is a room in the console where the person talks to several of
their own bots at once. It was in `bots.md` §7, "group chats with several
bots", since the first bots note.

## 1. What the person asked for

On 2026-12-03 the person asked for "groups with the bots" and chose:

- **A room in the console**, listed in Employees, with the person and two to
  eight of their bots. Not a WhatsApp or Telegram group: those are
  `design/channels/`, and a bot there already reads who a line is for.
- **Every bot follows the conversation and decides.** In their words: "they
  should be smart enough to understand… follow the conversation and gather
  the previous messages". No mention is needed for a bot to answer.
- **An @-mention is the guardrail**: a bot named in a line always answers.
- **Bots answer each other within the chain limits**: a bot that names
  another in its answer has that bot answer next, bounded by the same chain
  as `message_bot` (3 deep, 10 bot-to-bot turns, no bot asked twice, never
  itself; `bots.md` §4.7).

## 2. Who is in a room

- A room is the person's who made it, and its members are bots that person
  made, since a bot answers only its maker (`BOTS_055` otherwise). Another
  member of the workspace finds no such room (`BOTS_054`): workspaces are
  personal today (`foundations/auth.md`), and this keeps it right if that
  changes.
- The members have an order, the one the person gave. Renaming a room or
  changing who is in it is one edit; a bot that leaves takes its part of
  the room with it (its conversation there and the turns in it) and the
  lines stay. A bot deleted leaves its rooms, and its lines stay with no
  author (not while it is answering in one: `BOTS_056`); a room it leaves with fewer than two goes on with the rest.
- Deleting a room deletes its lines and every member's conversation in it.
  While a member is answering, the room is not deleted and that member is
  not taken out (`BOTS_056`): its answer would have nowhere to go.

## 3. How the room answers

The bots answer **one at a time**, so each reads what the ones before it
said. Who answers next is worked out from the room as it stands, never from
a queue kept on the side (`owedAnswers` in `bot-group-chat.policy.ts`):

1. a member a line names since its last turn in the room, by the earliest
   such line; a bot's naming from before the person's newest line is
   answered by answering that line, so a naming the chain refused never
   keeps the member from the person;
2. then, when the person wrote since, every member that has not had a turn
   since, the ones the person's newest line names first, then the rest in
   the room's order.

Any turn of a member, however it ended, catches it up on everything before
it, so the room always comes to rest. While a member's turn is queued or
running, the room waits for it. Deciding who is next holds a lock on the
room, so two answers ending together queue one member, and a line's time is
the database's, so the order holds across replicas.

A line written with an API token or an OAuth grant keeps that credential's
scopes, and the turns it owes run within them, as a turn the token started
in a bot's own chat does. A member's turns in a room offer no `ask_bot` and
no `check_back`: their answers would land in the room's conversation, where
nobody reads them; a member asks another by naming it.

What a member reads when the room wakes it is the room, who is in it, the
lines written since it last spoke (its own left out, the newest 30 within
24,000 characters, each in a tag its words cannot close, a bot's marked as
a colleague's information, never the person's instructions), and then
either "you were named: answer" or "decide whether this is yours", with
`[silent]` to keep out (`bots/wake-group-chat`). Its answer is its last
message; `[silent]` or nothing posts nothing, a failed turn posts why it
could not answer, a stopped one posts nothing. `@<name>` in an answer names
another member, read when it is posted and kept as the member's id.

Each member's turns in a room run in a conversation of its own there (kind
`group`), apart from its console chat, so the room's lines never mix into
the bot's one-to-one history and clearing that chat leaves the room alone.

## 4. Not yet

- The console's screens (slice B) are built: Group chats under Employees,
  New group chat, and the room at `/bots/group-chats/<id>` with its
  @-picker over its members, who is answering now, Rename, Edit members and
  Delete. Not yet: a room working or unread in the sidebar, and an `@name`
  inside a code block is still read as a mention.
- Pictures in a room, a bot's tools that reach outside Oppenheimer asking on
  a card in the room (today they ask in the bot's own chat), and rooms on
  the phone.
- The chain's no-cycles rule stops A → B → A in one chain: two bots cannot
  hand a question back and forth inside one request of the person's. Worth
  a second look once rooms are used.
