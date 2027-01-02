import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { ExternalEventSourcePort } from '../application/external-event-source.port';
import type { InboundEventLookupPort } from '../application/inbound-event-lookup.port';
import type { WatchedSubjectsPort } from '../application/watched-subjects.port';
import type { InboundEventRepositoryPort } from '../database/inbound-event.repository.port';

/**
 * The inbound-events module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type InboundEventLookupFake = PortFake<InboundEventLookupPort>;

export function inboundEventLookupFake(
  answers: Partial<InboundEventLookupPort> = {},
): InboundEventLookupFake {
  const fake = fakeOf<InboundEventLookupPort>('InboundEventLookupPort');
  return fake.track({
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findMatching: vi.fn(answers.findMatching ?? fake.unexpected('findMatching')),
  });
}

export type InboundEventRepositoryFake = PortFake<InboundEventRepositoryPort>;

export function inboundEventRepositoryFake(
  answers: Partial<InboundEventRepositoryPort> = {},
): InboundEventRepositoryFake {
  const fake = fakeOf<InboundEventRepositoryPort>('InboundEventRepositoryPort');
  return fake.track({
    receive: vi.fn(answers.receive ?? fake.unexpected('receive')),
    findDelivery: vi.fn(answers.findDelivery ?? fake.unexpected('findDelivery')),
    recordProcessed: vi.fn(answers.recordProcessed ?? fake.unexpected('recordProcessed')),
    markFailed: vi.fn(answers.markFailed ?? fake.unexpected('markFailed')),
    restageUnprocessed: vi.fn(answers.restageUnprocessed ?? fake.unexpected('restageUnprocessed')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findMatching: vi.fn(answers.findMatching ?? fake.unexpected('findMatching')),
    deleteDeliveriesBefore: vi.fn(
      answers.deleteDeliveriesBefore ?? fake.unexpected('deleteDeliveriesBefore'),
    ),
    deleteEventsBefore: vi.fn(answers.deleteEventsBefore ?? fake.unexpected('deleteEventsBefore')),
  });
}

export type WatchedSubjectsFake = PortFake<WatchedSubjectsPort>;

export function watchedSubjectsFake(
  answers: Partial<WatchedSubjectsPort> = {},
): WatchedSubjectsFake {
  const fake = fakeOf<WatchedSubjectsPort>('WatchedSubjectsPort');
  return fake.track({
    findWatchedSubjects: vi.fn(
      answers.findWatchedSubjects ?? fake.unexpected('findWatchedSubjects'),
    ),
  });
}

export type ExternalEventSourceFake = PortFake<ExternalEventSourcePort, 'id'>;

export function externalEventSourceFake(
  answers: Partial<ExternalEventSourcePort> = {},
): ExternalEventSourceFake {
  const fake = fakeOf<ExternalEventSourcePort>('ExternalEventSourcePort');
  return fake.track({
    id: answers.id ?? 'github',
    accepts: vi.fn(answers.accepts ?? fake.unexpected('accepts')),
    resolveTenants: vi.fn(answers.resolveTenants ?? fake.unexpected('resolveTenants')),
    normalize: vi.fn(answers.normalize ?? fake.unexpected('normalize')),
  });
}
