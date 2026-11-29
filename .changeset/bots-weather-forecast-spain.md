---
'@oppenheimer/api': minor
'@oppenheimer/translations': patch
---

Bots can read the official weather forecast with `weather_forecast({ location,
start, end })`, Spain first, from AEMET. It resolves the municipality (asking
when a name is several), reads the window on the place's own clock, and gives
each value with the interval it is for: the temperature at its hour,
precipitation and the strongest gust from that hour to the next, the chance of
precipitation for AEMET's whole period. AEMET's Meteoalerta warnings for the
province come apart from the forecast, with zone, level and exact validity. A
value AEMET did not give is unavailable, never zero; a window past the
forecast's coverage, a forecast over twelve hours old and warnings that could
not be read are said as such, never as a forecast or as "no warnings". AEMET
limiting the calls is `BOTS_051`, which the bot reads as a wait.
