import { Inject, Injectable } from '@nestjs/common';
import { Clock, Duration, Time } from '@oppenheimer/backend-core';
import { z } from 'zod';
import {
  type BotToolArea,
  type BotToolDefinition,
  defineBotTool,
  notDone,
} from '../../../application/tools/bot-tool.factory';
import { causeOf } from '../../../domain/messages/bot-step-cause.policy';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import type { WeatherWarnings } from '../domain/weather-forecast.policy';
import {
  FORECAST_STALE_AFTER_MS,
  forecastForWindow,
  localIntervalOf,
  localTimeOf,
  noForecastReason,
  noWarningsInWindow,
  WEATHER_WINDOW_MAX_MS,
  type WeatherForecastAnswer,
  type WeatherValue,
  type WeatherWarning,
  type WeatherWarningsAnswer,
  warningsForWindow,
  weatherValueText,
  windowInstantOf,
} from '../domain/weather-forecast.policy';
import {
  type AnyWeatherPlace,
  choosePlace,
  type PlaceResolution,
  resolveWeatherPlace,
  type WeatherPlace,
  type WorldWeatherPlace,
} from '../domain/weather-place.policy';
import type {
  WeatherForecastPort,
  WeatherForecastRead,
  WeatherLocatorPort,
  WeatherPlaceLookup,
} from '../infrastructure/weather-forecast.port';
import { WEATHER_FORECAST, WEATHER_LOCATOR, WORLD_WEATHER_FORECAST } from '../places.di-tokens';

/** Forecasts one turn may ask for. */
export const WEATHER_CALLS_PER_TURN = 6;

/** AEMET's levels, in English first, with AEMET's own word kept. */
const LEVELS: Readonly<Record<string, string>> = {
  amarillo: 'Yellow',
  naranja: 'Orange',
  rojo: 'Red',
  verde: 'Green',
};

/** A place as the answer names it: where it is, and for Spain its INE code. */
function placeLabel(place: AnyWeatherPlace): string {
  if (place.source === 'aemet') return `${place.name} (${place.province}, Spain, INE ${place.id})`;
  return `${place.name} (${[place.area, place.country].filter(Boolean).join(', ')})`;
}

/**
 * `weather_forecast`: the forecast for one place and window, anywhere, and
 * the official warnings beside it, never mixed. Read-only. Which provider
 * answers is the place's: a name that is a Spanish municipality is AEMET's,
 * the official service; any other is looked up worldwide and answered by
 * MET Norway. That is coverage, not fallback: a failed AEMET read is said as
 * failed, never quietly replaced by a model forecast. What is decided (which
 * values fall in the window, when a forecast is too old, when "no warnings"
 * may be said) is `weather-forecast.policy.ts`; this writes it out.
 */
@Injectable()
export class BotWeatherToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists it: beside the other reads of the web. */
  readonly group = 'web' as const;

  constructor(
    @Inject(WEATHER_FORECAST) private readonly spain: WeatherForecastPort<WeatherPlace>,
    @Inject(WORLD_WEATHER_FORECAST)
    private readonly world: WeatherForecastPort<WorldWeatherPlace>,
    @Inject(WEATHER_LOCATOR) private readonly locator: WeatherLocatorPort,
    private readonly clock: Clock,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    const windowMaxHours = String(Duration.milliseconds(WEATHER_WINDOW_MAX_MS).toHours());
    return [
      defineBotTool({
        name: 'weather_forecast',
        readOnly: true,
        scope: 'bots:write',
        description: promptText('weather/tools.weather-forecast', {
          callsPerTurn: String(WEATHER_CALLS_PER_TURN),
          windowMaxHours,
        }),
        input: z.object({
          location: z
            .string()
            .min(2)
            .max(120)
            .describe(promptText('weather/tools.weather-forecast-location')),
          start: z.string().max(40).describe(promptText('weather/tools.weather-forecast-start')),
          end: z
            .string()
            .max(40)
            .describe(promptText('weather/tools.weather-forecast-end', { windowMaxHours })),
        }),
        run: async (input, context, signal) => {
          if (!context.budget.take('weather_forecast', WEATHER_CALLS_PER_TURN)) {
            return notDone(
              promptText('weather/tools.refused-turn-has', {
                callsPerTurn: String(WEATHER_CALLS_PER_TURN),
              }),
              causeOf('forecastsSpent', { max: String(WEATHER_CALLS_PER_TURN) }),
            );
          }
          const resolved = await this.resolve(input.location, signal);
          if (resolved.kind === 'failed') {
            return notDone(
              promptText('weather/tools.lookup-failed', {
                location: input.location,
                reason: resolved.reason,
              }),
              resolved.reason,
            );
          }
          if (resolved.kind === 'ambiguous') {
            return notDone(
              promptText('weather/tools.place-ambiguous', {
                location: input.location,
                candidates: resolved.candidates.map(placeLabel).join('; '),
              }),
              causeOf('placeAmbiguous'),
            );
          }
          if (resolved.kind === 'unknown') {
            const said =
              resolved.suggestions.length > 0
                ? promptText('weather/tools.place-unknown-suggestions', {
                    location: input.location,
                    suggestions: resolved.suggestions.map(placeLabel).join('; '),
                  })
                : promptText('weather/tools.place-unknown', { location: input.location });
            return notDone(said, causeOf('placeUnknown'));
          }
          const { place } = resolved;
          const start = windowInstantOf(input.start, place.timeZone);
          const end = windowInstantOf(input.end, place.timeZone);
          if (!start)
            return notDone(
              promptText('weather/tools.refused-time', { value: input.start }),
              causeOf('notATime', { value: input.start }),
            );
          if (!end)
            return notDone(
              promptText('weather/tools.refused-time', { value: input.end }),
              causeOf('notATime', { value: input.end }),
            );
          if (end <= start)
            return notDone(
              promptText('weather/tools.refused-window-order'),
              causeOf('windowOrder'),
            );
          if (
            Time.fromDate(end)
              .since(Time.fromDate(start))
              .compareTo(Duration.milliseconds(WEATHER_WINDOW_MAX_MS)) > 0
          ) {
            return notDone(
              promptText('weather/tools.refused-window-wide', { windowMaxHours }),
              causeOf('windowWide', { hours: windowMaxHours }),
            );
          }
          const now = this.clock.now().toDate();
          if (end <= now) {
            return notDone(
              promptText('weather/tools.refused-window-past', {
                end: localTimeOf(end, place.timeZone),
              }),
              causeOf('windowPast'),
            );
          }
          const window = { start, end };
          const [forecast, warnings] = await this.read(place, signal);
          const answer =
            forecast.kind === 'failed'
              ? forecast
              : forecastForWindow(forecast.forecast, window, now);
          const content = [
            promptText('weather/tools.header', {
              provider: promptText(
                place.source === 'aemet'
                  ? 'weather/tools.provider-aemet'
                  : 'weather/tools.provider-world',
              ),
              place: placeLabel(place),
              timeZone: place.timeZone,
              window: localIntervalOf(start, end, place.timeZone),
            }),
            ...forecastLines(answer, place.timeZone),
            '',
            ...warningLines(warningsForWindow(warnings, window), place),
          ].join('\n');
          const missing = noForecastReason(answer);
          return missing ? notDone(content, missing) : content;
        },
      }),
    ];
  }

  /**
   * The place a name means (`choosePlace`): the Spanish catalogue, and a
   * worldwide lookup unless the name is qualified or an INE code that Spain
   * answers alone. A failed lookup leaves a Spanish municipality to AEMET;
   * for any other name it is the answer.
   */
  private async resolve(
    location: string,
    signal: AbortSignal,
  ): Promise<PlaceResolution<AnyWeatherPlace> | Extract<WeatherPlaceLookup, { kind: 'failed' }>> {
    const spanish = resolveWeatherPlace(location);
    const spainAlone =
      spanish.kind !== 'unknown' && (/[,(]/.test(location) || /^\s*\d{5}\s*$/.test(location));
    if (spainAlone || spanish.kind === 'ambiguous') return spanish;
    const lookup = await this.locator.locate(location, signal);
    if (lookup.kind === 'failed') {
      if (spanish.kind === 'place') return spanish;
      return lookup;
    }
    return choosePlace(location, spanish, lookup.places);
  }

  private read(
    place: AnyWeatherPlace,
    signal: AbortSignal,
  ): Promise<[WeatherForecastRead, WeatherWarnings]> {
    return place.source === 'aemet'
      ? Promise.all([this.spain.forecast(place, signal), this.spain.warnings(place, signal)])
      : Promise.all([this.world.forecast(place, signal), this.world.warnings(place, signal)]);
  }
}

function forecastLines(answer: WeatherForecastAnswer, timeZone: string): string[] {
  if (answer.kind === 'failed') {
    return [promptText('weather/tools.forecast-failed', { reason: answer.reason })];
  }
  const local = (at: Date) => localTimeOf(at, timeZone);
  const interval = (item: { start: Date; end: Date }) =>
    localIntervalOf(item.start, item.end, timeZone);
  if (answer.kind === 'stale') {
    return [
      promptText('weather/tools.forecast-stale', {
        issuedAt: local(answer.issuedAt),
        staleHours: String(Duration.milliseconds(FORECAST_STALE_AFTER_MS).toHours()),
      }),
    ];
  }
  if (answer.kind === 'outside') {
    return [
      answer.coverage
        ? promptText('weather/tools.forecast-outside', { coverage: interval(answer.coverage) })
        : promptText('weather/tools.forecast-outside-none'),
    ];
  }
  const trace = promptText('weather/tools.trace');
  const temperature = (value: WeatherValue) => weatherValueText(value, '°C', trace);
  const lines = [promptText('weather/tools.issued', { issuedAt: local(answer.issuedAt) })];
  if (answer.before) {
    lines.push(promptText('weather/tools.before-coverage', { interval: interval(answer.before) }));
  }
  for (const row of answer.hours) {
    lines.push(
      promptText('weather/tools.hour-row', {
        interval: interval(row),
        at: local(row.start).slice(11, 16),
        temperature: temperature(row.temperature),
        precipitation: weatherValueText(row.precipitation, 'mm', trace),
        gust: weatherValueText(row.gust, 'km/h', trace),
      }),
    );
  }
  if (answer.endTemperature) {
    lines.push(
      promptText('weather/tools.end-temperature', {
        at: local(answer.endTemperature.at),
        temperature: temperature(answer.endTemperature.value),
      }),
    );
  }
  if (answer.after) {
    lines.push(promptText('weather/tools.after-coverage', { interval: interval(answer.after) }));
  }
  if (answer.probabilities.length === 0) {
    lines.push(promptText('weather/tools.probabilities-none'));
  } else {
    lines.push(promptText('weather/tools.probabilities'));
    for (const item of answer.probabilities) {
      lines.push(
        promptText('weather/tools.probability-row', {
          interval: interval(item),
          probability: weatherValueText(item.value, '%', trace),
        }),
      );
    }
  }
  return lines;
}

function warningLines(answer: WeatherWarningsAnswer, place: AnyWeatherPlace): string[] {
  const header =
    place.source === 'aemet'
      ? promptText('weather/tools.warnings-header', { province: place.province })
      : promptText('weather/tools.warnings-header-world', { place: placeLabel(place) });
  if (answer.kind === 'unavailable') {
    return [header, promptText('weather/tools.warnings-unavailable', { reason: answer.reason })];
  }
  const local = (at: Date | null) =>
    at ? localTimeOf(at, place.timeZone) : promptText('weather/tools.warning-unknown-time');
  const coveredUntil = answer.coveredUntil ? local(answer.coveredUntil) : '';
  const lines = [header, ...answer.inWindow.map((warning) => warningRow(warning, local))];
  if (answer.unread.length > 0) {
    lines.push(promptText('weather/tools.warnings-unread', { titles: answer.unread.join('; ') }));
  }
  if (noWarningsInWindow(answer)) {
    lines.push(promptText('weather/tools.warnings-none', { coveredUntil }));
  } else if (answer.inWindow.length === 0 && answer.unread.length === 0) {
    lines.push(
      answer.coveredUntil
        ? promptText('weather/tools.warnings-none-so-far', { coveredUntil })
        : promptText('weather/tools.warnings-none-unknown-reach'),
    );
  } else if (answer.coverageShort && answer.coveredUntil) {
    lines.push(promptText('weather/tools.warnings-reach', { coveredUntil }));
  }
  return lines;
}

function warningRow(warning: WeatherWarning, local: (at: Date | null) => string): string {
  const level = warning.level
    ? `${LEVELS[warning.level.toLowerCase()] ?? warning.level} (${warning.level})`
    : warning.severity;
  return promptText('weather/tools.warning-row', {
    level,
    severity: warning.severity,
    event: warning.event,
    area: warning.zone ? `${warning.area} [${warning.zone}]` : warning.area,
    onset: local(warning.onset),
    expires: local(warning.expires),
    headline: warning.headline.replace(/\.$/, ''),
    description: warning.description,
  });
}
