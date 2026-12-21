<!-- What the tools tell a model about chat effects: the descriptions of `play_effect` and `play_effects`, their answers and refusals, from `bot-effect-tools.factory.ts`. The console plays the effect once over the screen as the call lands; a reload does not play it again. -->

<!-- fragment: play-effect -->

Plays one effect over the person's chat, once, to mark a moment worth celebrating.

Plays an effect over the person's chat for a moment, once, as the call lands; a reload does not play it again. Play one when the person asks for one, and, unasked, on a moment that stands out: the person is celebrating or plainly delighted ("let's go!", "awesome work!", "we did it"), praises a job you finished together, or a piece of work they cared about is done (a release out, the month's invoices filed, a goal met, money in). That is when one effect fits; do not let it pass with only words. Ordinary work gets none: handing you a task, a step done along the way, a status, a question, a plain "ok, thanks". Never on every reply, never twice in a row for the same kind of thing, and never when the news is bad and the person is worried. It is only for fun: it changes nothing, and it does not replace your reply. When the person asks for several effects or all of them, use `play_effects` instead, once.

Limits: {{effectsPerTurn}} effects a turn.

<!-- fragment: play-effect-effect -->

Which effect, picked by the moment: `confetti` or `fireworks` to celebrate (tests went green, a goal was met), `rocket` for something shipped or deployed, `trophy` for a win, a record or a goal reached, `money` when money comes in (a payment, a sale, an invoice paid), `balloons` or `stars` for a happy moment, `hearts` for thanks or warmth, `love` for a burst of affection (the person says they love you, or something lovely happens), `snow` for a winter or calm mood, `rain` for a gloomy mood told lightly, `matrix` for a hacker moment, `jedi` (a lightsaber duel) for a Star Wars line or a job done like a Jedi, `ironman` for a Tony Stark moment or a suit-up, `ninja` for something done fast and quietly, `dragon` for something fierce or epic, `wizard` for work that felt like magic, `chef` for a chef's kiss or something cooked to perfection, `bombs` for a playful drama (something blew up, or the person asks you to blow something up).

<!-- fragment: played -->

Played {{effect}} for the person. Carry on with your reply; no need to mention it unless it adds something.

<!-- fragment: effects-spent -->

Not played: this turn has already played {{effectsPerTurn}} effects, the most one turn may. Carry on with your reply.

<!-- fragment: play-effects -->

Plays several effects in turn, only when the person asks for several or all.

Plays several effects over the person's chat, one after another, each once, in the order given: only when the person explicitly asks for several effects, a show, or all of them ("play all the animations", "show me every effect"), never unasked. One call plays the whole sequence, so do not wait for the person to say "next". It changes nothing, and it does not replace your reply.

Limits: {{sequencesPerTurn}} sequence a turn.

<!-- fragment: play-effects-effects -->

The effects to play, in order, each at most once. To play all of them, list every one in this order: {{effects}}.

<!-- fragment: played-sequence -->

Playing {{effects}} for the person, one after another. Carry on with your reply; no need to list them again.

<!-- fragment: sequence-spent -->

Not played: this turn has already played a sequence of effects, the most one turn may. Carry on with your reply.
