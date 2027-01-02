import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { ClaudeRemoteControlLookupPort } from '../application/claude-remote-control-lookup.port';
import type { SessionReaderPort } from '../database/session.repository.port';
import type { UserSettingsRepositoryPort } from '../database/user-settings.repository.port';
import type { AvatarStoragePort } from '../infrastructure/avatar-storage.port';
import type { ProfileAuthPort } from '../infrastructure/profile-auth.port';

/**
 * The profile module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type UserSettingsRepositoryFake = PortFake<UserSettingsRepositoryPort>;

export function userSettingsRepositoryFake(
  answers: Partial<UserSettingsRepositoryPort> = {},
): UserSettingsRepositoryFake {
  const fake = fakeOf<UserSettingsRepositoryPort>('UserSettingsRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    edit: vi.fn(answers.edit ?? fake.unexpected('edit')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type ClaudeRemoteControlLookupFake = PortFake<ClaudeRemoteControlLookupPort>;

export function claudeRemoteControlLookupFake(
  answers: Partial<ClaudeRemoteControlLookupPort> = {},
): ClaudeRemoteControlLookupFake {
  const fake = fakeOf<ClaudeRemoteControlLookupPort>('ClaudeRemoteControlLookupPort');
  return fake.track({
    findClaudeRemoteControl: vi.fn(
      answers.findClaudeRemoteControl ?? fake.unexpected('findClaudeRemoteControl'),
    ),
  });
}

export type ProfileAuthFake = PortFake<ProfileAuthPort>;

export function profileAuthFake(answers: Partial<ProfileAuthPort> = {}): ProfileAuthFake {
  const fake = fakeOf<ProfileAuthPort>('ProfileAuthPort');
  return fake.track({
    changePassword: vi.fn(answers.changePassword ?? fake.unexpected('changePassword')),
    revokeSession: vi.fn(answers.revokeSession ?? fake.unexpected('revokeSession')),
    revokeOtherSessions: vi.fn(
      answers.revokeOtherSessions ?? fake.unexpected('revokeOtherSessions'),
    ),
    requestEmailChange: vi.fn(answers.requestEmailChange ?? fake.unexpected('requestEmailChange')),
  });
}

export type SessionReaderFake = PortFake<SessionReaderPort>;

export function sessionReaderFake(answers: Partial<SessionReaderPort> = {}): SessionReaderFake {
  const fake = fakeOf<SessionReaderPort>('SessionReaderPort');
  return fake.track({
    findActiveByUserId: vi.fn(answers.findActiveByUserId ?? fake.unexpected('findActiveByUserId')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findActivePage: vi.fn(answers.findActivePage ?? fake.unexpected('findActivePage')),
  });
}

export type AvatarStorageFake = PortFake<AvatarStoragePort>;

export function avatarStorageFake(answers: Partial<AvatarStoragePort> = {}): AvatarStorageFake {
  const fake = fakeOf<AvatarStoragePort>('AvatarStoragePort');
  return fake.track({
    store: vi.fn(answers.store ?? fake.unexpected('store')),
    remove: vi.fn(answers.remove ?? fake.unexpected('remove')),
    resolveUrl: vi.fn(answers.resolveUrl ?? fake.unexpected('resolveUrl')),
  });
}
