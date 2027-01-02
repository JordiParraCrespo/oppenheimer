import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { InboxMarkRepositoryPort } from '../database/inbox-mark.repository.port';
import type { InboxReportRepositoryPort } from '../database/inbox-report.repository.port';
import type { InboxReportFilesPort } from '../infrastructure/inbox-report-files.port';

/**
 * The inbox module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type InboxReportRepositoryFake = PortFake<InboxReportRepositoryPort>;

export function inboxReportRepositoryFake(
  answers: Partial<InboxReportRepositoryPort> = {},
): InboxReportRepositoryFake {
  const fake = fakeOf<InboxReportRepositoryPort>('InboxReportRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    saveAnswer: vi.fn(answers.saveAnswer ?? fake.unexpected('saveAnswer')),
  });
}

export type InboxMarkRepositoryFake = PortFake<InboxMarkRepositoryPort>;

export function inboxMarkRepositoryFake(
  answers: Partial<InboxMarkRepositoryPort> = {},
): InboxMarkRepositoryFake {
  const fake = fakeOf<InboxMarkRepositoryPort>('InboxMarkRepositoryPort');
  return fake.track({
    upsert: vi.fn(answers.upsert ?? fake.unexpected('upsert')),
    upsertAll: vi.fn(answers.upsertAll ?? fake.unexpected('upsertAll')),
    findOne: vi.fn(answers.findOne ?? fake.unexpected('findOne')),
    findInForce: vi.fn(answers.findInForce ?? fake.unexpected('findInForce')),
    findByKeys: vi.fn(answers.findByKeys ?? fake.unexpected('findByKeys')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    clear: vi.fn(answers.clear ?? fake.unexpected('clear')),
    findInForcePage: vi.fn(answers.findInForcePage ?? fake.unexpected('findInForcePage')),
  });
}

export type InboxReportFilesFake = PortFake<InboxReportFilesPort>;

export function inboxReportFilesFake(
  answers: Partial<InboxReportFilesPort> = {},
): InboxReportFilesFake {
  const fake = fakeOf<InboxReportFilesPort>('InboxReportFilesPort');
  return fake.track({
    store: vi.fn(answers.store ?? fake.unexpected('store')),
    read: vi.fn(answers.read ?? fake.unexpected('read')),
    remove: vi.fn(answers.remove ?? fake.unexpected('remove')),
  });
}
