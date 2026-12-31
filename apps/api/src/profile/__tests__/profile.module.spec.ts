import type { Provider } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { CLAUDE_REMOTE_CONTROL_LOOKUP, USER_SETTINGS_REPOSITORY } from '../profile.di-tokens';
import { ProfileModule } from '../profile.module';
import { userSettingsRepositoryFake } from './profile-ports.spec-support';

const providers: Provider[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, ProfileModule);
const exported: unknown[] = Reflect.getMetadata(MODULE_METADATA.EXPORTS, ProfileModule);

describe('ProfileModule', () => {
  // Bound to anything else, or not exported, the hosts module cannot tell a
  // host what the account chose, or the API does not boot.
  it('offers other modules the Claude app switch from its settings repository', async () => {
    const repository = userSettingsRepositoryFake();
    const module = await Test.createTestingModule({
      providers: [
        { provide: USER_SETTINGS_REPOSITORY, useValue: repository },
        ...providers.filter(
          (provider) =>
            typeof provider === 'object' &&
            'provide' in provider &&
            provider.provide === CLAUDE_REMOTE_CONTROL_LOOKUP,
        ),
      ],
    }).compile();

    expect(module.get(CLAUDE_REMOTE_CONTROL_LOOKUP)).toBe(repository);
    expect(exported).toContain(CLAUDE_REMOTE_CONTROL_LOOKUP);
  });
});
