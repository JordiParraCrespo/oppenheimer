import type { Provider } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import {
  AUTOMATION_RUN_COUNT_READER,
  AUTOMATION_RUN_REPOSITORY,
  SESSION_RUN_READER,
} from '../automations.di-tokens';
import { AutomationsModule } from '../automations.module';
import { automationRunRepositoryFake } from './automations-ports.spec-support';

const providers: Provider[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AutomationsModule);
const exported: unknown[] = Reflect.getMetadata(MODULE_METADATA.EXPORTS, AutomationsModule);

describe('AutomationsModule', () => {
  // Bound to anything else, or not exported, the workspace feed and the
  // analytics that read runs through these tokens fail when they are used, or
  // the API does not boot.
  it.each([
    ['the count of runs', AUTOMATION_RUN_COUNT_READER],
    ['the run of a session', SESSION_RUN_READER],
  ])('offers other modules %s from its run repository', async (_what, token) => {
    const runs = automationRunRepositoryFake();
    const module = await Test.createTestingModule({
      providers: [
        { provide: AUTOMATION_RUN_REPOSITORY, useValue: runs },
        ...providers.filter(
          (provider) =>
            typeof provider === 'object' && 'provide' in provider && provider.provide === token,
        ),
      ],
    }).compile();

    expect(module.get(token)).toBe(runs);
    expect(exported).toContain(token);
  });
});
