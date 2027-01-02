import { ConfigService } from '@nestjs/config';
import { Duration } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { AutomationLimitsResolver } from '../application/automation-limits.resolver';
import type { WorkspaceLimits } from '../domain/automation-limits.policy';
import { automationSettingsRepositoryFake } from './automations-ports.spec-support';

const saved: WorkspaceLimits = {
  maxRunsPerAutomationHour: 4,
  maxRunsPerWorkspaceHour: 30,
  overlap: 'queue',
  maxRunSeconds: 99_999,
};

function resolver(config: Record<string, number> = {}) {
  const settings = automationSettingsRepositoryFake({
    find: vi.fn(async () => saved),
  });
  const configService = new ConfigService({ automations: config });
  return { limits: new AutomationLimitsResolver(settings, configService) };
}

describe('AutomationLimitsResolver', () => {
  it('resolves the same limits from overrides already read as from the store', async () => {
    const { limits } = resolver();
    const automation = { maxRunsPerHour: 2, overlap: null };
    expect(limits.resolveWith(saved, automation)).toEqual(
      await limits.resolve(testId('org-1'), automation),
    );
    expect(limits.resolveWith(saved)).toEqual(await limits.resolve(testId('org-1')));
  });

  it("names the platform's run ceiling, configured or default", () => {
    expect(resolver().limits.maxRunCeilingMs).toBe(6 * Duration.hours(1).toMilliseconds());
    expect(resolver({ maxRunSeconds: 120 }).limits.maxRunCeilingMs).toBe(120_000);
  });
});
