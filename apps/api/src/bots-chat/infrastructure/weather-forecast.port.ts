import type { WeatherForecast, WeatherWarnings } from '../domain/places/weather-forecast.policy';
import type { AnyWeatherPlace, WorldWeatherPlace } from '../domain/places/weather-place.policy';

/** What reading a place's forecast came to: the forecast, or why there is none, in words for the model. */
export type WeatherForecastRead =
  | { kind: 'forecast'; forecast: WeatherForecast }
  | { kind: 'failed'; reason: string };

/**
 * A forecast and the official warnings for a kind of place: AEMET's for a
 * Spanish municipality, MET Norway's for anywhere else. Neither call throws
 * for the provider being down or answering something unreadable: that is a
 * `failed` read, or warnings `unavailable`. A rate limit is the one throw
 * (the module's 429).
 */
export interface WeatherForecastPort<P extends AnyWeatherPlace> {
  forecast(place: P, signal: AbortSignal): Promise<WeatherForecastRead>;
  warnings(place: P, signal: AbortSignal): Promise<WeatherWarnings>;
}

/** What looking a name up came to: the places it may be, or why there is no answer. */
export type WeatherPlaceLookup =
  | { kind: 'found'; places: readonly WorldWeatherPlace[] }
  | { kind: 'failed'; reason: string };

/** Finds the places a name may be, worldwide, with each one's clock. A rate limit is the one throw. */
export interface WeatherLocatorPort {
  locate(location: string, signal: AbortSignal): Promise<WeatherPlaceLookup>;
}
