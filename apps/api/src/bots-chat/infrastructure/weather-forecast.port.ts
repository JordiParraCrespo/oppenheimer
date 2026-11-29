import type { WeatherForecast, WeatherWarnings } from '../domain/weather-forecast.policy';
import type { WeatherPlace } from '../domain/weather-place.policy';

/** What reading a place's forecast came to: the forecast, or why there is none, in words for the model. */
export type WeatherForecastRead =
  | { kind: 'forecast'; forecast: WeatherForecast }
  | { kind: 'failed'; reason: string };

/**
 * The official forecast and warnings for a place, read for a bot. Spain's,
 * from AEMET, is the one there is; a provider for another country is one
 * more adapter behind this port. Neither call throws for the provider being
 * down or answering something unreadable: that is a `failed` read, or
 * warnings `unavailable`. A rate limit is the one throw (the module's 429).
 */
export interface WeatherForecastPort {
  /** The provider's name, as the answer credits it. */
  readonly provider: string;
  forecast(place: WeatherPlace, signal: AbortSignal): Promise<WeatherForecastRead>;
  warnings(place: WeatherPlace, signal: AbortSignal): Promise<WeatherWarnings>;
}
