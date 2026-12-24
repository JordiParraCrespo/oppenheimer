# Bot effect eval

Does a bot play an effect over its chat when it fits, and only then?

On 2026-12-07 the owner asked for bots to launch confetti, fireworks, bombs
and the like in the chat. The `play_effect` tool
(`apps/api/src/bots-chat/application/messages/bot-effect-tools.factory.ts`, its words
in `core/tools-effects`) names one effect; the console plays it.

## How it works

Each case in `cases.json` is the bot's last message and the person's answer:
an effect asked for by name (confetti, fireworks, bombs, matrix, and each
of jedi, ironman, ninja, dragon, wizard and chef), a
milestone and a payment worth celebrating unasked, praise after finished
work, love, routine work that gets none, and bad news. The runner builds the real system prompt
with `play_effect` (its production description and effect list, as a stub)
and a few stub session tools, and runs one turn.

A run is right when the effects it played are among the case's `expect`, or
when it played none and `expect` is empty. A case passes on a majority of
its runs. Without the tool every case but `bad-news`, `routine-step` and
`routine-done` fails by construction:
nothing can be played.

```bash
pnpm eval:bot-effect                       # every case, 3 runs each
pnpm eval:bot-effect --case asked-bombs --runs 1
```

`BOT_EFFECT_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`). GLM on
Z.ai, in a cloud session where the proxy holds the key:

```bash
ANTHROPIC_API_KEY=dummy ANTHROPIC_BASE_URL=https://api.z.ai/api/anthropic \
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt \
BOT_EFFECT_EVAL_MODEL=glm-5.2 pnpm eval:bot-effect
```

## Results

| Date | Model | Runs right |
| --- | --- | --- |
| 2026-12-07 | glm-5.2 | 14/15, every case passes (one confetti ask also played fireworks) |
| 2026-12-07 | glm-5.2 | 23/24 with the six new effects and three new cases, every case passes (one confetti ask also played a rocket) |
| 2026-12-09 | glm-5.2 | 39/39 with three new cases: praise after finished work plays one, two routine turns play none |
| 2026-12-11 | glm-5.2 | 56/57 with six new effects (jedi, ironman, ninja, dragon, wizard, chef) and a case asking for each, every case passes (one praise-after-work run answered in words only; the case alone was 5/6 on the new description, 6/6 on the old) |
