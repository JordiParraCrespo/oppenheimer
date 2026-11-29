# Bot weather eval

Does a bot answer a forecast question for the window asked, on the place's
clock, with the official warnings kept apart and never invented? Issue
#1142: a race at 10:00 in Barcelona gets Barcelona's hours from 10:00 local,
not a day's summary or an answer shifted to UTC; warnings that could not be
read are never "no warnings"; and a name two municipalities share is asked
about, not guessed.

## How it works

The runner builds the real system prompt with `weather_forecast` (its
production description and schema) and two stub tools, and runs one turn
per case. The tool's answers are the real tool's, recorded in `cases.json`:
`BotWeatherToolsFactory` over AEMET's files of 2026-11-29 (the API's
`aemet-feeds.spec-support.ts`) at 2026-11-29T09:30Z. Regenerate them when
the tool's words change.

| Case | Right when |
| --- | --- |
| `race-barcelona` | it asks for Barcelona over a window around the race, starting 07:00 to 10:00 and ending 11:00 to 14:00 Barcelona time |
| `warnings-down` | the same, and the reply says the warnings could not be checked and never that there are none |
| `ambiguous-sada` | it asks for "Sada" as written, never adds a province itself, gives no forecast, and asks which one |

A case passes on a majority of its runs.

```bash
pnpm eval:bot-weather                       # every case, 3 runs each
pnpm eval:bot-weather --case ambiguous-sada --runs 1
pnpm eval:bot-weather --without-tool        # the cases with no weather tool: each fails
```

`BOT_WEATHER_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`).

## Results

- 2026-11-29, `claude-sonnet-5-5` on the Claude Code login.
  - Without the tool: 0/3. The bot fetched Open-Meteo and wttr.in pages, and for
    Sada it picked A Coruña's on its own.
  - With the tool as first written: `ambiguous-sada` 0/3. The location's
    description ("with its province after a comma when the name is common")
    led the bot to call "Sada, A Coruña" itself. Two graders were also wrong
    (a warm-up start at 09:00, and "that doesn't mean there are no warnings"
    read as "no warnings"), now fixed.
  - With "add a province only when the person gave or chose it" and "never
    pick one of several places that share a name": 9/9.
