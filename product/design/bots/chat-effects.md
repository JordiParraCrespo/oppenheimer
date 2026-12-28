# Chat effects

A bot can play an effect over its chat: confetti, fireworks, bombs,
balloons, hearts, snow, stars, rain (with lightning), a rocket, money, a
trophy, matrix code rain, a love attack (hearts bursting round one big
beating heart), a lightsaber duel, Iron Man, a ninja, a dragon, a wizard or
a chef, drawn by the console over the whole screen
for a few seconds. Asked for by the owner on 2026-12-07 ("the bots can
launch confetti, or show fireworks, launch bombs and more in the chat
view"); rain, rocket, money, trophy, matrix and the love attack added
the same day at their pick from a list of ideas. Proposed the same day.
Six more added on 2026-12-11, the owner's own picks ("I want my ironman
and my jedi"): `jedi`, two lightsabers, blue and red, spinning in to clash
in the middle; `ironman`, an arc reactor lighting up and a mechanical arm
flying across on gold thrust; `ninja`, a ninja dashing across in smoke
with throwing stars after it; `dragon`, a dragon a third of the screen
tall roaring through the middle, breathing a jet of fire, embers raining
down after it; `wizard`, a wand drawing an arc of sparkles until its spell goes off;
`chef`, the chef with dishes thrown up around them and a chef's kiss.

## Decided

- **One tool, `play_effect { effect }`** (and `play_effects` for a show, below)
  (`apps/api/src/bots-chat/application/messages/bot-effect-tools.factory.ts`, its
  words in `prompts/core/tools-effects.md`). The model names an effect from
  a fixed list (`CHAT_EFFECTS` in `@oppenheimer/shared/schemas/chat-effect`);
  the console owns how each one looks, so no code of the model's runs and
  every effect reads in light and dark. The tool changes nothing, reaches
  nothing and never asks first. It sits under Self in Settings →
  Permissions, where the owner can turn it off like any tool.
- **When**: when the person asks for one, and now and then unasked on a
  moment that stands out: the person is celebrating or plainly delighted
  ("let's go!", "awesome work!"), praises a job finished together, or a
  piece of work they cared about is done (a release, the month's invoices
  filed, a goal met, money in). Ordinary work gets none: a task handed
  over, a step done along the way, a status, a question, a plain "ok,
  thanks" (2026-12-09: a bot let "lets go, awesome work!" after the
  month's invoices were filed pass with words only; the owner wants an
  effect there and none during routine work). Never on every reply, never
  twice in a row for the same kind of thing, never on bad news while the
  person is worried. `rain` is for a gloomy mood told lightly and `bombs`
  for playful drama, never for a real failure. The `bot-effect` eval holds
  this (`scripts/evals/bot-effect/`).
- **Two a turn** (`EFFECTS_PER_TURN`): a celebration, not a light show. A
  third is refused in words the model carries on from.
- **A show only when asked** (2026-12-08): when the person explicitly asks
  for several effects or all of them ("play all the animations"), one
  `play_effects { effects }` call plays them one after another in a single
  turn, without the person saying "next". Each effect at most once, so a
  sequence is bounded by the list (`CHAT_EFFECT_SEQUENCE_MAX`, 19); one
  sequence a turn, and no `play_effect` after it. All of them play in the
  list's order: confetti, fireworks, balloons, stars, trophy, rocket, money,
  hearts, love, snow, rain, matrix, jedi, ironman, ninja, dragon, wizard,
  chef, bombs. The two-a-turn cap still holds
  for `play_effect`, the effects a bot plays unasked.
- **One at a time.** The console plays every effect through one queue: the
  next starts a moment after the last has gone, never over it, and at most
  one sequence's worth waits. Leaving the chat or moving to another bot stops
  the effect on screen and drops those waiting with their timers; a reader
  who turns on reduced motion mid-sequence sees nothing more start.
- **Played once, as it lands.** Nothing is stored beyond the call's step:
  the chat plays a `play_effect` step that ended well when it arrives while
  the chat is open (`apps/web/src/bots/bot-transcript/hooks/use-chat-effects.ts`).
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
