import { fakeOf, type PortFake } from '../../../../__tests__/port-fake.spec-support';
import type { PlacesUsageRepositoryPort } from '../database/places-usage.repository.port';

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
