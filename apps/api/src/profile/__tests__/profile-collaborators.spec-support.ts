import { I18nService } from '@oppenheimer/backend-i18n';
import { vi } from 'vitest';
import { storageServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import {
  delegatedSessionFake,
  sessionCacheFake,
} from '../../auth/__tests__/auth-ports.spec-support';
import { userRepositoryFake } from '../../users/__tests__/users-ports.spec-support';
import { LocaleResolver } from '../application/locale.resolver';
import { AvatarStorageAdapter } from '../infrastructure/avatar-storage.adapter';
import { ProfileAuthGateway } from '../infrastructure/profile-auth.gateway';
import { userSettingsRepositoryFake } from './profile-ports.spec-support';

/**
 * The profile module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function avatarStorageAdapterFake(answers: Partial<AvatarStorageAdapter> = {}) {
  const fake = fakeOf<AvatarStorageAdapter>('AvatarStorageAdapter');
  return fake.track(
    Object.assign(new AvatarStorageAdapter(storageServiceFake()), {
      store: vi.fn(answers.store ?? fake.unexpected('store')),
      remove: vi.fn(answers.remove ?? fake.unexpected('remove')),
      resolveUrl: vi.fn(answers.resolveUrl ?? fake.unexpected('resolveUrl')),
    }),
  );
}

export function profileAuthGatewayFake(answers: Partial<ProfileAuthGateway> = {}) {
  const fake = fakeOf<ProfileAuthGateway>('ProfileAuthGateway');
  return fake.track(
    Object.assign(new ProfileAuthGateway(delegatedSessionFake(), sessionCacheFake()), {
      changePassword: vi.fn(answers.changePassword ?? fake.unexpected('changePassword')),
      revokeSession: vi.fn(answers.revokeSession ?? fake.unexpected('revokeSession')),
      revokeOtherSessions: vi.fn(
        answers.revokeOtherSessions ?? fake.unexpected('revokeOtherSessions'),
      ),
      requestEmailChange: vi.fn(
        answers.requestEmailChange ?? fake.unexpected('requestEmailChange'),
      ),
    }),
  );
}

export function localeResolverFake(answers: Partial<LocaleResolver> = {}) {
  const fake = fakeOf<LocaleResolver>('LocaleResolver');
  return fake.track(
    Object.assign(
      new LocaleResolver(
        new I18nService({ bundles: {} }),
        userSettingsRepositoryFake(),
        userRepositoryFake(),
      ),
      {
        resolveForRecipient: vi.fn(
          answers.resolveForRecipient ?? fake.unexpected('resolveForRecipient'),
        ),
        resolveForEmailRecipient: vi.fn(
          answers.resolveForEmailRecipient ?? fake.unexpected('resolveForEmailRecipient'),
        ),
      },
    ),
  );
}
