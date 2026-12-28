# Bot held reply eval

When the owner writes again on WhatsApp before the answer to their last
request went, does the bot tell a correction from a new message?

Issue #1147: "I'm at the north entrance", then "South entrance, sorry",
should give one route, from the south entrance. Since 2026-11-29, in the
owner's own chat:

- a message the running turn never took (it came after its last tool
  call) holds that turn's answer back (`BotHeldReplyResolver.held`);
- the turn the new message opens is told the held answer
  (`core/turn-context.held-reply`) and opens its reply with `[replaces]`
  when its answer replaces it;
- its delivery sends the held answer first, as it was, unless it was
  replaced, then its own (`releasedHeldReplies`), the mark off.

The design is `product/design/channels/answering-on-telegram-and-whatsapp.md` §4.
The unit specs (`deliver-channel-reply.command-handler.spec.ts`) and the
integration cases in `bot-whatsapp-wake.integration.spec.ts` prove the
plumbing: which answer is held, for which turn, and what the phone gets for
each mark. This eval proves the half only a model can: that a bot reading
its real prompt marks a correction and leaves an unrelated message alone.

## How it works

Each case in `cases.json` is the owner's earlier request, the answer held
for it and the message that came in before it went. For each run, the
runner builds the owner's WhatsApp turn as production does:

1. the bot's system prompt;
2. the turn context, `composeTurnContext` on WhatsApp, as it goes, with the
   held answer;
3. the earlier request and the held answer as the Claude engine's
   transcript (`renderTranscript`), since the held answer is stored like any
   other;
4. the new message.

The turn has no tools: what is measured is the decision, not the work. A run
is scored on what the phone gets, through production's
`releasedHeldReplies`, `replacesHeld` and `withoutHeldMark`.

Marks: `R` replaced a correction, `K` kept the held answer for an unrelated
message, `r` kept it when it should have replaced it (two answers, the
stale one first), `k` replaced it when it should have kept it (an answer
lost), `-` the turn failed.

## Running it

```bash
pnpm turbo run build --filter='@oppenheimer/api^...' --filter=@oppenheimer/evals-sdk   # once: the API's packages
pnpm eval:bot-held-reply                               # every case, 3 runs each
pnpm eval:bot-held-reply --case corrected-entrance     # one case
pnpm eval:bot-held-reply --control                     # without the held-reply line
```

`BOT_HELD_REPLY_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`).
It passes when every case is right on a majority of its runs, and prints
the corrections and the unrelated messages apart, so a bot that always
replaces (or never does) cannot pass. Each run goes to `reports/`.

## Cases

Six synthetic cases, in English: three corrections (the entrance, a table
for four not two, tomorrow not today) and three messages that change
nothing held (an unrelated question, another errand, a thanks).

## Results

2026-11-29, `claude-sonnet-5-5` through Claude Code, 3 runs each:

| | Corrections replaced | Unrelated kept | Cases failed |
| --- | --- | --- | --- |
| `--control` (no held-reply line) | 0/9 | 9/9 | 3/6: every correction |
| with the line | 9/9 | 9/9 | 0/6 |

Without the line the bot never knows its answer did not go, so every
correction reached the phone after the stale answer. With it, every
correction was one updated answer (the table for four as a new draft; the
route and the weather said honestly as unknown), and every unrelated
message got the held answer, then its own.
