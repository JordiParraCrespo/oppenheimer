import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../../../__tests__/port-fake.spec-support';
import type { SessionShareAdmissionPort } from '../application/session-share-admission.port';
import type { SessionShareRepositoryPort } from '../database/session-share.repository.port';

/** `sharing`'s ports, typed: a method nobody gave an answer for fails the test that calls it. */

export type SessionShareRepositoryFake = PortFake<SessionShareRepositoryPort>;

export function sessionShareRepositoryFake(
  answers: Partial<SessionShareRepositoryPort> = {},
): SessionShareRepositoryFake {
  const fake = fakeOf<SessionShareRepositoryPort>('SessionShareRepositoryPort');
  return fake.track({
    upsert: vi.fn(answers.upsert ?? fake.unexpected('upsert')),
    updatePeople: vi.fn(answers.updatePeople ?? fake.unexpected('updatePeople')),
    findOneBySession: vi.fn(answers.findOneBySession ?? fake.unexpected('findOneBySession')),
    findOneBySlug: vi.fn(answers.findOneBySlug ?? fake.unexpected('findOneBySlug')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type SessionShareAdmissionFake = PortFake<SessionShareAdmissionPort>;

export function sessionShareAdmissionFake(
  answers: Partial<SessionShareAdmissionPort> = {},
): SessionShareAdmissionFake {
  const fake = fakeOf<SessionShareAdmissionPort>('SessionShareAdmissionPort');
  return fake.track({
    shareAdmits: vi.fn(answers.shareAdmits ?? fake.unexpected('shareAdmits')),
  });
}
