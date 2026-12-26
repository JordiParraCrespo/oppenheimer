import { describe, expect, it } from 'vitest';
import type { AutomationSettingsOrmEntity } from '../database/automation-settings.orm-entity';
import { workspaceLimitsOf } from '../domain/automation-limits.policy';
import { CREATED, UPDATED } from './automation-rows.spec-support';

/**
 * A workspace's stored limits. What breaks it: a column that is no limit
 * overriding one, or an overlap this build does not know deciding a run.
 */

describe('a workspace’s stored limits', () => {
  const row = (overrides: Partial<AutomationSettingsOrmEntity> = {}) => ({
    organizationId: 'org-1',
    maxRunsPerAutomationHour: 4,
    maxRunsPerWorkspaceHour: 30,
    liveRunsPerHost: 2,
    overlap: 'queue',
    staleTtlSeconds: 600,
    missedGraceSeconds: 60,
    maxRunSeconds: 1800,
    createdAt: CREATED,
    updatedAt: UPDATED,
    ...overrides,
  });

  it('are no override when the workspace has no row', () => {
    expect(workspaceLimitsOf(null)).toStrictEqual({});
  });

  it('are the row’s limits and nothing else of the row', () => {
    expect(workspaceLimitsOf(row())).toStrictEqual({
      maxRunsPerAutomationHour: 4,
      maxRunsPerWorkspaceHour: 30,
      liveRunsPerHost: 2,
      overlap: 'queue',
      staleTtlSeconds: 600,
      missedGraceSeconds: 60,
      maxRunSeconds: 1800,
    });
  });

  it('read an overlap this build does not know as no override, and keep the rest', () => {
    expect(workspaceLimitsOf(row({ overlap: 'parallel', maxRunSeconds: null }))).toStrictEqual({
      maxRunsPerAutomationHour: 4,
      maxRunsPerWorkspaceHour: 30,
      liveRunsPerHost: 2,
      overlap: null,
      staleTtlSeconds: 600,
      missedGraceSeconds: 60,
      maxRunSeconds: null,
    });
  });
});
