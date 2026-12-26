import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import { type CalendarConnectionRepositoryPort } from '../database/calendar-connection.repository.port';
import type { CalendarEventRepositoryPort } from '../database/calendar-event.repository.port';
import { type CalendarProviderPort } from '../infrastructure/calendar-provider.port';
import type { TokenSealerPort } from '../infrastructure/token-sealer.port';

/**
 * The calendar module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type TokenSealerFake = PortFake<TokenSealerPort>;

export function tokenSealerFake(answers: Partial<TokenSealerPort> = {}): TokenSealerFake {
  const fake = fakeOf<TokenSealerPort>('TokenSealerPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    seal: vi.fn(answers.seal ?? fake.unexpected('seal')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
  });
}

export type CalendarProviderFake = PortFake<CalendarProviderPort>;

export function calendarProviderFake(
  answers: Partial<CalendarProviderPort> = {},
): CalendarProviderFake {
  const fake = fakeOf<CalendarProviderPort>('CalendarProviderPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    authorizationUrl: vi.fn(answers.authorizationUrl ?? fake.unexpected('authorizationUrl')),
    exchange: vi.fn(answers.exchange ?? fake.unexpected('exchange')),
    listEvents: vi.fn(answers.listEvents ?? fake.unexpected('listEvents')),
    revoke: vi.fn(answers.revoke ?? fake.unexpected('revoke')),
  });
}

export type CalendarConnectionRepositoryFake = PortFake<CalendarConnectionRepositoryPort>;

export function calendarConnectionRepositoryFake(
  answers: Partial<CalendarConnectionRepositoryPort> = {},
): CalendarConnectionRepositoryFake {
  const fake = fakeOf<CalendarConnectionRepositoryPort>('CalendarConnectionRepositoryPort');
  return fake.track({
    findAllOwn: vi.fn(answers.findAllOwn ?? fake.unexpected('findAllOwn')),
    findOwnById: vi.fn(answers.findOwnById ?? fake.unexpected('findOwnById')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    saveGrant: vi.fn(answers.saveGrant ?? fake.unexpected('saveGrant')),
    markRevoked: vi.fn(answers.markRevoked ?? fake.unexpected('markRevoked')),
    fillSubject: vi.fn(answers.fillSubject ?? fake.unexpected('fillSubject')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type CalendarEventRepositoryFake = PortFake<CalendarEventRepositoryPort>;

export function calendarEventRepositoryFake(
  answers: Partial<CalendarEventRepositoryPort> = {},
): CalendarEventRepositoryFake {
  const fake = fakeOf<CalendarEventRepositoryPort>('CalendarEventRepositoryPort');
  return fake.track({
    findInRange: vi.fn(answers.findInRange ?? fake.unexpected('findInRange')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    saveEdit: vi.fn(answers.saveEdit ?? fake.unexpected('saveEdit')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    findRangePage: vi.fn(answers.findRangePage ?? fake.unexpected('findRangePage')),
  });
}
