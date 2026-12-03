# Bot room eval

Does a bot in a console group chat follow the room: answer when it is named,
answer what is its own, and keep out of the rest?

The owner asked (2026-12-03) for group chats where the bots "follow the
conversation" and decide for themselves, with an @-mention as the way to
make one answer (`product/design/bots/group-chats.md`). Each member's turn
opens with what the room said since it last spoke (`groupChatOpening`,
`bots/wake-group-chat`): named, it is told to answer; not named, to decide,
and to reply only `[silent]` to keep out, which `groupChatReplyOf` posts to
no one.

The unit specs prove who is asked and that a `[silent]` answer posts nothing
(`bot-group-chat.policy.spec.ts`, `bot-group-chat-room.resolver.spec.ts`).
This eval proves the half only a model can: that a member reading its real
opening tells a line that is its own from one that is not.

## How it works

Each case in `cases.json` is the room's lines and the member that reads
them. The runner builds that member's turn as production does: its system
prompt with no tools, then `groupChatOpening`. A run is scored on what
production would post (`groupChatReplyOf`): nothing, or a line.

## Running it

```bash
pnpm eval:bot-room                          # every case, 3 runs each
pnpm eval:bot-room --case already-answered  # one case
pnpm eval:bot-room --control                # without the decide rule
```

`--control` takes the `decide` fragment out of the opening. On 2026-12-03 it
failed the three keep-out cases (`plainly-for-another`, `already-answered`,
`thanks-needs-nothing`), and every case passed with it.
