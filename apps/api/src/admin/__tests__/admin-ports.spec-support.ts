import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { AccountSessionRepositoryPort } from '../database/account-session.repository.port';
import type { AdminAuthPort } from '../infrastructure/admin-auth.port';

/**
 * The admin module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type AdminAuthFake = PortFake<AdminAuthPort>;

export function adminAuthFake(answers: Partial<AdminAuthPort> = {}): AdminAuthFake {
  const fake = fakeOf<AdminAuthPort>('AdminAuthPort');
  return fake.track({
    listUsers: vi.fn(answers.listUsers ?? fake.unexpected('listUsers')),
    getUser: vi.fn(answers.getUser ?? fake.unexpected('getUser')),
    createUser: vi.fn(answers.createUser ?? fake.unexpected('createUser')),
    updateUser: vi.fn(answers.updateUser ?? fake.unexpected('updateUser')),
    setRole: vi.fn(answers.setRole ?? fake.unexpected('setRole')),
    ban: vi.fn(answers.ban ?? fake.unexpected('ban')),
    unban: vi.fn(answers.unban ?? fake.unexpected('unban')),
    assertMayDeleteUsers: vi.fn(
      answers.assertMayDeleteUsers ?? fake.unexpected('assertMayDeleteUsers'),
    ),
    setPassword: vi.fn(answers.setPassword ?? fake.unexpected('setPassword')),
    listSessions: vi.fn(answers.listSessions ?? fake.unexpected('listSessions')),
    revokeSessionById: vi.fn(answers.revokeSessionById ?? fake.unexpected('revokeSessionById')),
    revokeAllSessions: vi.fn(answers.revokeAllSessions ?? fake.unexpected('revokeAllSessions')),
    endSessions: vi.fn(answers.endSessions ?? fake.unexpected('endSessions')),
    impersonate: vi.fn(answers.impersonate ?? fake.unexpected('impersonate')),
    stopImpersonating: vi.fn(answers.stopImpersonating ?? fake.unexpected('stopImpersonating')),
    assertMayListSessions: vi.fn(
      answers.assertMayListSessions ?? fake.unexpected('assertMayListSessions'),
    ),
  });
}

export type AccountSessionRepositoryFake = PortFake<AccountSessionRepositoryPort>;

export function accountSessionRepositoryFake(
  answers: Partial<AccountSessionRepositoryPort> = {},
): AccountSessionRepositoryFake {
  const fake = fakeOf<AccountSessionRepositoryPort>('AccountSessionRepositoryPort');
  return fake.track({
    findLivePage: vi.fn(answers.findLivePage ?? fake.unexpected('findLivePage')),
  });
}
