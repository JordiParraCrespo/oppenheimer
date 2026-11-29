import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod/v4';
import { WEATHER_FORECAST } from '../bots-chat.di-tokens';
import { promptText } from '../domain/bot-prompt-text.policy';
import {
  FORECAST_STALE_AFTER_MS,
  forecastForWindow,
  localIntervalOf,
  localTimeOf,
  noWarningsInWindow,
  WEATHER_WINDOW_MAX_MS,
  type WeatherForecast,
  type WeatherValue,
  type WeatherWarning,
  type WeatherWarningsAnswer,
  type WeatherWindow,
  warningsForWindow,
  weatherValueText,
  windowInstantOf,
} from '../domain/weather-forecast.policy';
import { resolveWeatherPlace, type WeatherPlace } from '../domain/weather-place.policy';
import type { WeatherForecastPort } from '../infrastructure/weather-forecast.port';
import { type BotToolArea, type BotToolDefinition, defineBotTool } from './bot-tool.factory';

/** Forecasts one turn may ask for. */
export const WEATHER_CALLS_PER_TURN = 6;
const HOUR = 3_600_000;

/** AEMET's levels, in English first, with AEMET's own word kept. */
const LEVELS: Readonly<Record<string, string>> = {
  amarillo: 'Yellow',
  naranja: 'Orange',
  rojo: 'Red',
  verde: 'Green',
};

const placeLabel = (place: WeatherPlace): string =>
  `${place.name} (${place.province}, INE ${place.id})`;

/**
 * `weather_forecast`: the official forecast for one place and window, and
 * the official warnings beside it, never mixed. Read-only; reaches AEMET
 * only, through `WeatherForecastPort`. What is decided (which values fall in
 * the window, when a forecast is too old, when "no warnings" may be said) is
 * `weather-forecast.policy.ts`; this writes it out for the model.
 */
@Injectable()
export class BotWeatherToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists it: beside the other reads of the web. */
  readonly group = 'web' as const;

  constructor(@Inject(WEATHER_FORECAST) private readonly weather: WeatherForecastPort) {}

  definitions(): readonly BotToolDefinition[] {
    const windowMaxHours = String(WEATHER_WINDOW_MAX_MS / HOUR);
    return [
      defineBotTool({
        name: 'weather_forecast',
        readOnly: true,
        scope: 'bots:write',
        description: promptText('weather/tools.weather-forecast', {
          callsPerTurn: String(WEATHER_CALLS_PER_TURN),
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
            return promptText('weather/tools.refused-turn-has', {
              callsPerTurn: String(WEATHER_CALLS_PER_TURN),
            });
          }
          const resolved = resolveWeatherPlace(input.location);
          if (resolved.kind === 'ambiguous') {
            return promptText('weather/tools.place-ambiguous', {
              location: input.location,
              candidates: resolved.candidates.map(placeLabel).join('; '),
            });
          }
          if (resolved.kind === 'unknown') {
            return resolved.suggestions.length > 0
              ? promptText('weather/tools.place-unknown-suggestions', {
                  location: input.location,
                  suggestions: resolved.suggestions.map(placeLabel).join('; '),
                })
              : promptText('weather/tools.place-unknown', { location: input.location });
          }
          const { place } = resolved;
          const start = windowInstantOf(input.start, place.timeZone);
          const end = windowInstantOf(input.end, place.timeZone);
          if (!start) return promptText('weather/tools.refused-time', { value: input.start });
          if (!end) return promptText('weather/tools.refused-time', { value: input.end });
          if (end <= start) return promptText('weather/tools.refused-window-order');
          if (end.getTime() - start.getTime() > WEATHER_WINDOW_MAX_MS) {
            return promptText('weather/tools.refused-window-wide', { windowMaxHours });
          }
          const now = new Date();
          if (end <= now) {
            return promptText('weather/tools.refused-window-past', {
              end: localTimeOf(end, place.timeZone),
            });
          }
          const window = { start, end };
          const [forecast, warnings] = await Promise.all([
            this.weather.forecast(place, signal),
            this.weather.warnings(place, signal),
          ]);
          return [
            promptText('weather/tools.header', {
              place: place.name,
              province: place.province,
              id: place.id,
              timeZone: place.timeZone,
              window: localIntervalOf(start, end, place.timeZone),
            }),
            ...(forecast.kind === 'failed'
              ? [promptText('weather/tools.forecast-failed', { reason: forecast.reason })]
              : forecastLines(forecast.forecast, window, place.timeZone, now)),
            '',
            ...warningLines(warningsForWindow(warnings, window), place),
          ].join('\n');
        },
      }),
    ];
  }
}

function forecastLines(
  forecast: WeatherForecast,
  window: WeatherWindow,
  timeZone: string,
  now: Date,
): string[] {
  const answer = forecastForWindow(forecast, window, now);
  const local = (at: Date) => localTimeOf(at, timeZone);
  const interval = (item: { start: Date; end: Date }) =>
    localIntervalOf(item.start, item.end, timeZone);
  if (answer.kind === 'stale') {
    return [
      promptText('weather/tools.forecast-stale', {
        issuedAt: local(answer.issuedAt),
        staleHours: String(FORECAST_STALE_AFTER_MS / HOUR),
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
  const lines = [promptText('weather/tools.issued', { issuedAt: local(forecast.issuedAt) })];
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

function warningLines(answer: WeatherWarningsAnswer, place: WeatherPlace): string[] {
  const header = promptText('weather/tools.warnings-header', { province: place.province });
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
