---
'@oppenheimer/api': minor
'@oppenheimer/translations': patch
---

Bots can read the weather forecast for any place with `weather_forecast({
location, start, end })`: for Spain AEMET's official forecast and warnings,
elsewhere MET Norway's model forecast with the place found by Open-Meteo's
geocoding. It resolves the place (asking when a name is several), reads the
window on the place's own clock, and gives
each value with the interval it is for: the temperature at its hour,
precipitation and the strongest gust from that hour to the next, the chance of
precipitation for the provider's whole period. AEMET's Meteoalerta warnings for the
province come apart from the forecast (outside Spain none is connected yet,
said as such), with zone, level and exact validity. A
value a provider did not give is unavailable, never zero; a window past the
forecast's coverage, a forecast over twelve hours old and warnings that could
not be read are said as such, never as a forecast or as "no warnings". A provider
limiting the calls is `BOTS_053`, which the bot reads as a wait.
