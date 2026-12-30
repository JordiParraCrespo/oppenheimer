<!-- What `weather_forecast` tells a model: its description (the first line is the tool's one-line summary), its fields, its answers and its refusals, from `bot-weather-tools.factory.ts`. Every value keeps the interval it is for; nothing unread or uncovered is ever said as zero or as "no warnings". -->

<!-- fragment: weather-forecast -->

Forecast and official warnings for a place and time window, kept apart.

Reads the forecast for one place and one time window, and the official weather warnings that bear on it, as two separate blocks. Ask for the place where the person will be at that time (they may be travelling), never their home by default: take it from what they said, or what you remember of their plans, and ask when neither tells you. Never pick one of several places that share a name: ask the person. Give the window on the place's own clock (2026-11-30T10:00, no offset) unless the person gave an offset; the answer names the place's time zone and writes every time on it. Each value says the interval it is for: keep it when you answer, and never split a period's chance of precipitation into hours. A value marked unavailable was not given: it is not zero. A window outside the forecast's coverage, a forecast too old to use, or warnings that could not be read are said as such: never answer them as a forecast or as "no warnings". It only reads.

Coverage: in Spain it is AEMET, the official service: one municipality, its hourly forecast for about the next two days (temperature, precipitation, strongest gust, and the chance of precipitation per period) and its Meteoalerta warnings for the province. Elsewhere it is MET Norway's model forecast for the place's coordinates (temperature and precipitation by the hour, the chance of precipitation only where MET has it, no gusts), and no official warnings source is connected there yet.

Limits: {{callsPerTurn}} forecasts a turn; the window is at most {{windowMaxHours}} hours.

<!-- fragment: weather-forecast-location -->

The place as the person named it: a town or city anywhere, in English, Spanish or its own language ("Londres", "London"), or a Spanish municipality's five-digit municipal (INE) code. A Spanish town that shares its name with a place abroad at least as large (Guadalajara, Valencia) comes back as both, to ask between. Add a province, region or country only when the person gave or chose it, or plainly means it (the trip they told you about): a name several places share comes back as the list to ask them from, and guessing one forecasts the wrong town. Required.

<!-- fragment: weather-forecast-start -->

The window's start, as YYYY-MM-DDTHH:mm on the place's clock (no offset), or an ISO time with an offset. Required.

<!-- fragment: weather-forecast-end -->

The window's end, the same way; after the start, at most {{windowMaxHours}} hours later. Required.

<!-- fragment: refused-turn-has -->

Refused: this turn has already asked for {{callsPerTurn}} forecasts, the limit. Answer with what you have.

<!-- fragment: refused-time -->

Refused: "{{value}}" is not a time. Write it as YYYY-MM-DDTHH:mm on the place's clock, or as an ISO time with an offset.

<!-- fragment: refused-window-order -->

Refused: the window ends before it starts. Call again with the start first, then the end.

<!-- fragment: refused-window-wide -->

Refused: the window is longer than {{windowMaxHours}} hours. Ask for the hours that matter.

<!-- fragment: refused-window-past -->

Refused: the window ended at {{end}}, before now. A forecast says nothing about the past: ask for a window from now on.

<!-- fragment: place-unknown -->

No place called "{{location}}" was found. Ask the person where they mean, or try the name with its country ("Name, Country").

<!-- fragment: place-unknown-suggestions -->

No place called exactly "{{location}}" was found. Spanish municipalities whose names start the same way: {{suggestions}}. Ask the person which one they mean; give the province or the INE code next time.

<!-- fragment: place-ambiguous -->

"{{location}}" is more than one place: {{candidates}}. Nothing was forecast. Ask the person which one they mean, then call again with its region or country ("Name, Region"), or for Spain the INE code.

<!-- fragment: aemet-unreachable -->

AEMET could not be reached.

<!-- fragment: header -->

{{provider}} forecast for {{place}}. Times are on the place's clock, {{timeZone}}. Window asked: {{window}}.

<!-- fragment: provider-aemet -->

AEMET (Spain's official weather service)

<!-- fragment: provider-world -->

MET Norway (a model forecast, not an official national service; data CC BY 4.0, place from GeoNames via Open-Meteo)

<!-- fragment: forecast-failed -->

No forecast: {{reason}} Say that the forecast is unavailable; do not answer from memory or a guess.

<!-- fragment: forecast-stale -->

No forecast: the latest forecast was issued at {{issuedAt}}, more than {{staleHours}} hours ago, so it is not used. Say the forecast is unavailable right now.

<!-- fragment: forecast-outside -->

No forecast for this window: the hourly forecast covers {{coverage}}, and the window is outside it. Say so; do not give a forecast for it. Ask for a window inside that range, or say the forecast does not reach that far yet.

<!-- fragment: forecast-outside-none -->

No forecast for this window: the provider's answer held no hourly values.

<!-- fragment: issued -->

Issued at {{issuedAt}}. Each hour below gives the temperature at the hour's start, and the precipitation and the strongest gust accumulated from that hour to the next.

<!-- fragment: hour-row -->

- {{interval}}: temperature at {{at}} {{temperature}}; precipitation {{precipitation}}; strongest gust {{gust}}

<!-- fragment: end-temperature -->

- Temperature at {{at}}: {{temperature}}

<!-- fragment: trace -->

a trace (under 0.1 mm)

<!-- fragment: probabilities -->

Chance of precipitation, for the periods the forecast gives it (a figure for the whole period, not for each hour in it):

<!-- fragment: probability-row -->

- {{interval}}: {{probability}}

<!-- fragment: probabilities-none -->

Chance of precipitation: the forecast gave none for this window.

<!-- fragment: before-coverage -->

Outside the forecast's coverage, so no values: {{interval}}.

<!-- fragment: after-coverage -->

Outside the forecast's coverage, so no values: {{interval}}. The hourly forecast does not reach that far yet.

<!-- fragment: warnings-header -->

Official warnings (AEMET Meteoalerta) for the province of {{province}}, kept apart from the forecast. Each names its zone; the place is in one of them, and AEMET's page for the municipality names which.

<!-- fragment: warnings-header-world -->

Official warnings for {{place}}, kept apart from the forecast:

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

These warnings are listed but could not be read, so their times are unknown: {{titles}}. Say they could not be read; do not say there are no warnings.

<!-- fragment: warnings-reach -->

AEMET's feed lists warnings only until {{coveredUntil}}, before the window ends: later ones may not be issued yet.

<!-- fragment: feed-no-issue-time -->

AEMET's forecast file does not say when it was issued.

<!-- fragment: feed-no-full-state -->

AEMET's warnings feed does not list the region's full state.

<!-- fragment: feed-no-info -->

An AEMET warning holds no text.

<!-- fragment: feed-too-large -->

A weather file was larger than any its provider publishes.

<!-- fragment: warnings-not-connected -->

no official warnings source is connected for {{country}} yet.

<!-- fragment: world-no-issue-time -->

MET Norway's forecast does not say when it was made.

<!-- fragment: world-unreadable -->

{{provider}} answered something that is not its forecast.

<!-- fragment: world-unreachable -->

The weather provider could not be reached.

<!-- fragment: lookup-failed -->

The place "{{location}}" could not be looked up: {{reason}} Nothing was forecast. Say the forecast is unavailable right now.
