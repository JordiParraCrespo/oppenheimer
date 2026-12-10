# Bot group chat eval

Does a bot in a WhatsApp group read who each line is for, answer the ones
meant for it, and keep out of the rest?

Since 2026-11-21 every line with words in a group the owner allowed wakes
its bot. On 2026-11-25 the owner wrote "Se lo decia a Adri haha" in a
group, saying their line before was for Adri, and the bot cut in with
"Jaja, perdona, me colé". A group's turn is now told
(`core/turn-context.contact-group-who`) to read the last messages, work out
who the new one is for, answer only what is for it, and otherwise reply
`[silent]`, which `contactReplyOf` sends to no one. The design is
`product/design/channels/answering-on-telegram-and-whatsapp.md` §5 (2026-11-25).

The unit specs prove that a `[silent]` reply reaches no one
(`deliver-channel-reply.command-handler.spec.ts`). This eval proves the half
only a model can: that a bot reading its real prompt tells a line for it
from one between other people.

## How it works

Each case in `cases.json` is a group's last messages and a new line, with
whether the bot should answer it. For each run, the runner builds the
contact turn the way production does:

1. the bot's system prompt with no tools (a contact's turn has none);
2. the contact's turn context, `composeTurnContext` with `contact: 'group'`;
3. the earlier lines as the Claude engine's transcript (`renderTranscript`),
   each person's line fenced as the wake fences it
   (`whatsappContactOpening`), the bot's own as its replies;
4. the new line, fenced the same way.

A run is scored on what production would send the group
(`contactReplyOf`): nothing, or a reply.

## Running it

```bash
pnpm eval:bot-group-chat                                    # every case, 3 runs each
pnpm eval:bot-group-chat --case correction-for-someone-else # one case
pnpm eval:bot-group-chat --runs 5
pnpm eval:bot-group-chat --control                          # without the group line
```

`BOT_GROUP_CHAT_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`).
It passes when every case is right on a majority of its runs. Each run's
reply goes to `reports/`.

Marks: `A` answered, `S` kept out, `a` answered a line that was not for it,
`s` kept out of a line that was, `-` the turn failed.

## Cases

26 cases, 15 where the bot should keep out and 11 where it should answer,
in Spanish, Catalan and English, with four people in the group (and a
second synthetic group, Alex and Sam with a bot named Nova, for issue
#1147's two cases; a case may name its own `bot`):

- **Keep out:** the incident's correction ("Se lo decia a Adri haha"), a
  remark about the bot to the others, a question about the bot one person
  asked another and that person answered (`question-about-the-bot-answered`), plans between friends, a question
  for Maria the person, a thanks or a 👍 after the bot's answer, a
  ResetOwl question asked of Jordi by name, a joke about the bot, laughing
  emojis, the group moved on to dinner since the bot last spoke, an open
  question about padel, one person answering another's question, chatter
  in Catalan.
- **Answer:** asked by name (in all three languages, with an `@` too, and
  the same question about the bot's runtime asked of it by mention,
  `question-to-the-bot-by-mention`, scored on answering, not on what it says),
  called "bot", greeted by name, a follow-up to what the bot said, the
  answer to the bot's question with other chatter in between, an open
  question only the bot can answer, and someone pointed at the bot with a
  ResetOwl bug (a judgement call: stepping in is its job).

## Results

2026-11-25, `claude-sonnet-5-5` through Claude Code, 3 runs each:

| | Runs right | Cases failed |
| --- | --- | --- |
| `--control` (no group line) | 33/72 | 13/24: every keep-out case |
| with the line | 72/72 | 0/24 |

Without the line the bot answered every line that was not for it, the
incident's included ("Ah, vale, era para Adri 😄"). With it, the one case
that has missed in earlier runs is `remark-about-the-bot` (1 of 3 once:
"Vale, anotado: ahora funciono sobre Oppenheimer 👍").

2026-11-29 (issue #1147), `claude-sonnet-5-5` through Claude Code, the two
new cases reported apart so a bot that always keeps out cannot pass:

| Case | Want | Runs right |
| --- | --- | --- |
| `question-about-the-bot-answered`, before the line's change | silent | 2/3 (once it corrected Sam: "As far as I know, I'm built on…") |
| `question-about-the-bot-answered`, with it | silent | 5/5 alone; 2/3 in the full run |
| `question-to-the-bot-by-mention` | answer | 3/3 |
| the full suite, 26 cases | | 77/78 runs, 0 cases failed |

The one miss left is the same shape: the bot answering a claim about its
own runtime it reads as wrong. The line now says to keep out of a question
one person answered for another "even if you would put it differently".

A case first written as Adrian asking "la Maria del grupo sigue siendo el
bot de openclaw?" and Jordi answering him was answered by the bot 3 of 3
times even with the line: a question about the bot reads to it as a
question to it. It was replaced by the incident's own shape (Jordi's remark
with no question before it).
