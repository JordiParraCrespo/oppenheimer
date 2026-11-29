<!-- What `weather_forecast` tells a model: its description, its answers and its refusals, from `bot-weather-tools.factory.ts`. Every value keeps the interval it is for; nothing unread or uncovered is ever said as zero or as "no warnings". -->

<!-- fragment: weather-forecast -->

Reads the official forecast for a place and a time window, and the official weather warnings that bear on it, separately. Spain only for now, from AEMET: one Spanish municipality, its hourly forecast for about the next two days (temperature, precipitation, strongest gust, and the chance of precipitation per period) and AEMET's Meteoalerta warnings for its province. Give the window on the place's own clock (2026-11-30T10:00, no offset) unless the person gave an offset; the answer names the place's time zone and writes every time on it. Each value says the interval it is for: keep it when you answer, and never split a period's probability into hours. Never pick one of several places that share a name: ask the person. A value marked unavailable was not given: it is not zero. A window outside the forecast's coverage, a forecast too old to use, or warnings that could not be read are said as such: never answer them as a forecast or as "no warnings". At most {{callsPerTurn}} calls per turn.

<!-- fragment: weather-forecast-location -->

The place as the person named it: a Spanish municipality's name, or its five-digit INE code. Add a province ("Mieres, Asturias") only when the person gave or chose it: a name several municipalities share comes back as the list to ask them from, and guessing one forecasts the wrong town.

<!-- fragment: weather-forecast-start -->

The window's start, as YYYY-MM-DDTHH:mm on the place's clock (no offset), or an ISO time with an offset.

<!-- fragment: weather-forecast-end -->

The window's end, the same way; after the start, at most {{windowMaxHours}} hours later.

<!-- fragment: refused-turn-has -->

Refused: this turn has already asked for {{callsPerTurn}} forecasts, the limit. Answer with what you have.

<!-- fragment: refused-time -->

Refused: "{{value}}" is not a time. Write it as YYYY-MM-DDTHH:mm on the place's clock, or as an ISO time with an offset.

<!-- fragment: refused-window-order -->

Refused: the window ends before it starts.

<!-- fragment: refused-window-wide -->

Refused: the window is longer than {{windowMaxHours}} hours. Ask for the hours that matter.

<!-- fragment: refused-window-past -->

Refused: the window ended at {{end}}, before now. A forecast says nothing about the past.

<!-- fragment: place-unknown -->

No Spanish municipality is called "{{location}}". Only places in Spain are covered for now (AEMET). Ask the person which municipality they mean, or try its official name.

<!-- fragment: place-unknown-suggestions -->

No Spanish municipality is called exactly "{{location}}". Names that start the same way: {{suggestions}}. Ask the person which one they mean; give the province or the INE code next time.

<!-- fragment: place-ambiguous -->

"{{location}}" is more than one Spanish municipality: {{candidates}}. Nothing was forecast. Ask the person which one they mean, then call again with the province ("Name, Province") or the INE code.

<!-- fragment: aemet-unreachable -->

AEMET could not be reached.

<!-- fragment: header -->

AEMET forecast for {{place}} ({{province}}, INE {{id}}). Times are on the place's clock, {{timeZone}}. Window asked: {{window}}.

<!-- fragment: forecast-failed -->

No forecast: {{reason}} Say that the forecast is unavailable; do not answer from memory or a guess.

<!-- fragment: forecast-stale -->

No forecast: the latest AEMET forecast was issued at {{issuedAt}}, more than {{staleHours}} hours ago, so it is not used. Say the forecast is unavailable right now.

<!-- fragment: forecast-outside -->

No forecast for this window: AEMET's hourly forecast covers {{coverage}}, and the window is outside it. Say so; do not give a forecast for it.

<!-- fragment: forecast-outside-none -->

No forecast for this window: AEMET's file held no hourly values.

<!-- fragment: issued -->

Issued at {{issuedAt}}. Each hour below gives the temperature at the hour's start, and the precipitation and the strongest gust accumulated from that hour to the next.

<!-- fragment: hour-row -->

- {{interval}}: temperature at {{at}} {{temperature}}; precipitation {{precipitation}}; strongest gust {{gust}}

<!-- fragment: end-temperature -->

- Temperature at {{at}}: {{temperature}}

<!-- fragment: trace -->

a trace (under 0.1 mm)

<!-- fragment: probabilities -->

Chance of precipitation, for whole periods as AEMET gives it (a figure for the period, not for each hour in it):

<!-- fragment: probability-row -->

- {{interval}}: {{probability}}

<!-- fragment: probabilities-none -->

Chance of precipitation: AEMET gave none for this window.

<!-- fragment: before-coverage -->

Outside the forecast's coverage, so no values: {{interval}}.

<!-- fragment: after-coverage -->

Outside the forecast's coverage, so no values: {{interval}}. AEMET's hourly forecast does not reach that far yet.

<!-- fragment: warnings-header -->

Official warnings (AEMET Meteoalerta) for the province of {{province}}, kept apart from the forecast. Each names its zone; the place is in one of them, and AEMET's page for the municipality names which.

<!-- fragment: warnings-unavailable -->

Warnings unavailable: {{reason}} This does not mean there are none. Say the warnings could not be checked.

<!-- fragment: warning-row -->

- {{level}} ({{severity}}), {{event}}, zone {{area}}: from {{onset}} to {{expires}}. {{headline}}. {{description}}

<!-- fragment: warning-unknown-time -->

not stated

<!-- fragment: warnings-none -->

No warnings in force for the province during the window (AEMET's feed lists every warning until {{coveredUntil}}).

<!-- fragment: warnings-none-so-far -->

No warnings listed for the province during the window so far, but AEMET's feed only lists warnings until {{coveredUntil}}, before the window ends: later ones may not be issued yet.

<!-- fragment: warnings-none-unknown-reach -->

No warnings listed for the province, but AEMET's feed did not say how far ahead it lists them, so this is not "no warnings" for the window.

<!-- fragment: warnings-unread -->

These warnings are listed but could not be read, so their times are unknown: {{titles}}. Do not say there are no warnings.

<!-- fragment: warnings-reach -->

AEMET's feed lists warnings only until {{coveredUntil}}, before the window ends: later ones may not be issued yet.

<!-- fragment: feed-no-issue-time -->

AEMET's forecast file does not say when it was issued.

<!-- fragment: feed-no-full-state -->

AEMET's warnings feed does not list the region's full state.

<!-- fragment: feed-no-info -->

An AEMET warning holds no text.

<!-- fragment: feed-too-large -->

An AEMET file was larger than any it publishes.
