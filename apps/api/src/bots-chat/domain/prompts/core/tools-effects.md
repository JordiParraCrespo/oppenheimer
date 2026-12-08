<!-- What the tools tell a model about chat effects: the description of `play_effect`, its answer and refusal, from `bot-effect-tools.factory.ts`. The console plays the effect once over the screen as the call lands; a reload does not play it again. -->

<!-- fragment: play-effect -->

Plays an effect over the person's chat, once, for a moment: `confetti` or `fireworks` to celebrate (tests went green, a goal was met), `rocket` for something shipped or deployed, `trophy` for a win, a record or a goal reached, `money` when money comes in (a payment, a sale, an invoice paid), `balloons` or `stars` for a happy moment, `hearts` for thanks or warmth, `love` for a burst of affection (the person says they love you, or something lovely happens), `snow` for a winter or calm mood, `rain` for a gloomy mood told lightly, `matrix` for a hacker moment, `bombs` for a playful drama (something blew up, or the person asks you to blow something up). Use it when the person asks for one, or now and then, unasked, when something worth celebrating happens in the conversation; never on every reply, and never when the news is bad and the person is worried. It is only for fun: it changes nothing, and it does not replace your reply. Up to {{effectsPerTurn}} effects a turn.

<!-- fragment: play-effect-effect -->

Which effect to play.

<!-- fragment: played -->

Played {{effect}} for the person. Carry on with your reply; no need to mention it unless it adds something.

<!-- fragment: effects-spent -->

Not played: this turn has already played {{effectsPerTurn}} effects, the most one turn may. Carry on with your reply.
