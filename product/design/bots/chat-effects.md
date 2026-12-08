# Chat effects

A bot can play an effect over its chat: confetti, fireworks, bombs,
balloons, hearts, snow, stars, rain (with lightning), a rocket, money, a
trophy, matrix code rain or a love attack (hearts bursting round one big
beating heart), drawn by the console over the whole screen
for a few seconds. Asked for by the owner on 2026-12-07 ("the bots can
launch confetti, or show fireworks, launch bombs and more in the chat
view"); rain, rocket, money, trophy, matrix and the love attack added
the same day at their pick from a list of ideas. Proposed the same day.

## Decided

- **One tool, `play_effect { effect }`**
  (`apps/api/src/bots-chat/application/bot-effect-tools.factory.ts`, its
  words in `prompts/core/tools-effects.md`). The model names an effect from
  a fixed list (`CHAT_EFFECTS` in `@oppenheimer/shared/schemas/chat-effect`);
  the console owns how each one looks, so no code of the model's runs and
  every effect reads in light and dark. The tool changes nothing, reaches
  nothing and never asks first. It sits under Self in Settings →
  Permissions, where the owner can turn it off like any tool.
- **When**: when the person asks for one, and now and then unasked when
  something worth celebrating happens (a release, a green suite, a goal
  met); never on every reply, never on bad news while the person is
  worried. `rain` is for a gloomy mood told lightly and `bombs` for playful
  drama, never for a real failure. The `bot-effect` eval holds this
  (`scripts/evals/bot-effect/`).
- **Two a turn** (`EFFECTS_PER_TURN`): a celebration, not a light show. A
  third is refused in words the model carries on from.
- **Played once, as it lands.** Nothing is stored beyond the call's step:
  the chat plays a `play_effect` step that ended well when it arrives while
  the chat is open (`apps/web/src/features/bots/hooks/use-chat-effects.ts`).
  The history a chat opens on, a reload, and an older page read by
  scrolling up never play. A refused call or an effect the console does not
  know plays nothing.
- **Quiet for those who asked for quiet.** Nothing plays under
  `prefers-reduced-motion`. The canvas is `aria-hidden`, takes no pointer
  events and is removed when its last particle is gone, after eight seconds
  at most, or when the chat closes.
- **Only where something draws it.** Not offered on Telegram, WhatsApp,
  Slack or a GitHub comment, where the reply goes out as text. The call's
  step shows in the activity line like any tool's, under the wrench.

## Not yet

- The phone app does not play effects; its chat shows the step.
- Sound, and an effect aimed at one message rather than the whole screen.
