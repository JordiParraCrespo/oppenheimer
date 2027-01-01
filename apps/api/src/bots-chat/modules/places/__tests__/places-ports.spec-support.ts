import { fakeOf, type PortFake } from '../../../../__tests__/port-fake.spec-support';
import type { PlacesUsageRepositoryPort } from '../database/places-usage.repository.port';
import type { AnyWeatherPlace } from '../domain/weather-place.policy';
import type { PlacesPort } from '../infrastructure/places.port';
import type {
  WeatherForecastPort,
  WeatherLocatorPort,
} from '../infrastructure/weather-forecast.port';

/** `places`' ports, typed: a method nobody gave an answer for fails the test that calls it. */

export type PlacesUsageRepositoryFake = PortFake<PlacesUsageRepositoryPort>;

export function placesUsageRepositoryFake(
  answers: Partial<PlacesUsageRepositoryPort> = {},
): PlacesUsageRepositoryFake {
  const fake = fakeOf<PlacesUsageRepositoryPort>('PlacesUsageRepositoryPort');
  return fake.track({
    reserve: vi.fn(answers.reserve ?? fake.unexpected('reserve')),
    findMonth: vi.fn(answers.findMonth ?? fake.unexpected('findMonth')),
  });
}

export type PlacesFake = PortFake<PlacesPort>;

export function placesFake(answers: Partial<PlacesPort> = {}): PlacesFake {
  const fake = fakeOf<PlacesPort>('PlacesPort');
  return fake.track({
    search: vi.fn(answers.search ?? fake.unexpected('search')),
    details: vi.fn(answers.details ?? fake.unexpected('details')),
  });
}

export type WeatherLocatorFake = PortFake<WeatherLocatorPort>;

export function weatherLocatorFake(answers: Partial<WeatherLocatorPort> = {}): WeatherLocatorFake {
  const fake = fakeOf<WeatherLocatorPort>('WeatherLocatorPort');
  return fake.track({
    locate: vi.fn(answers.locate ?? fake.unexpected('locate')),
  });
}

export type WeatherForecastFake<P extends AnyWeatherPlace> = PortFake<WeatherForecastPort<P>>;

export function weatherForecastFake<P extends AnyWeatherPlace>(
  answers: Partial<WeatherForecastPort<P>> = {},
): WeatherForecastFake<P> {
  const fake = fakeOf<WeatherForecastPort<P>>('WeatherForecastPort');
  return fake.track({
    forecast: vi.fn(answers.forecast ?? fake.unexpected('forecast')),
    warnings: vi.fn(answers.warnings ?? fake.unexpected('warnings')),
  });
}
