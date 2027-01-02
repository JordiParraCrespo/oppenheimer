import type { Provider } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { ROLE_BY_NAME_READER, ROLE_REPOSITORY } from '../roles.di-tokens';
import { RolesModule } from '../roles.module';
import { roleRepositoryFake } from './roles-ports.spec-support';

const providers: Provider[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, RolesModule);
const exported: unknown[] = Reflect.getMetadata(MODULE_METADATA.EXPORTS, RolesModule);

describe('RolesModule', () => {
  // Bound to anything else, or not exported, a new account gets no workspace:
  // its owner role is read through this token.
  it('offers other modules a role by its name from its own repository', async () => {
    const repository = roleRepositoryFake();
    const module = await Test.createTestingModule({
      providers: [
        { provide: ROLE_REPOSITORY, useValue: repository },
        ...providers.filter(
          (provider) =>
            typeof provider === 'object' &&
            'provide' in provider &&
            provider.provide === ROLE_BY_NAME_READER,
        ),
      ],
    }).compile();

    expect(module.get(ROLE_BY_NAME_READER)).toBe(repository);
    expect(exported).toContain(ROLE_BY_NAME_READER);
  });
});
