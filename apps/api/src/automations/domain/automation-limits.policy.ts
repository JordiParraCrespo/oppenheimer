import {
  AUTOMATION_OVERLAP_POLICIES,
  type AutomationOverlapPolicy,
} from '@oppenheimer/shared/automations';
import { oneOf } from '@oppenheimer/shared/json';
import { Duration } from '@oppenheimer/shared/time';

/**
 * The three-level configuration: the tightest of the platform
 * ceiling, the workspace's setting and the automation's own wins. One pure
 * resolver, read by every guard, so nothing hard-codes a number.
 */
export interface AutomationLimits {
  maxRunsPerAutomationHour: number;
  maxRunsPerWorkspaceHour: number;
  liveRunsPerHost: number;
  overlap: AutomationOverlapPolicy;
  staleTtlSeconds: number;
  missedGraceSeconds: number;
  maxRunSeconds: number;
  /** A host reporting less free disk than this is not given a run: a worktree needs room. */
  diskFloorBytes: number;
}

/** The platform's defaults (what a workspace gets) and ceilings (what nobody exceeds). */
export interface PlatformLimits {
  defaults: AutomationLimits;
  ceilings: Omit<AutomationLimits, 'overlap' | 'missedGraceSeconds' | 'diskFloorBytes'>;
}

/** The workspace row: every field optional, null is the platform default. */
export type WorkspaceLimits = Partial<{
  [K in keyof AutomationLimits]: AutomationLimits[K] | null;
}>;

/** The workspace's limits as they are stored: the overlap is any word the row holds. */
export type StoredWorkspaceLimits = {
  [K in keyof Omit<AutomationLimits, 'overlap' | 'diskFloorBytes'>]: AutomationLimits[K] | null;
} & { overlap: string | null };

/**
 * A workspace's `automation_settings` row as the limits it sets; no row is no
 * override. Pure, so the settings store and the scheduler's claim — which
 * reads the rows inside its own transaction — shape them the same way.
 */
export function workspaceLimitsOf(record: StoredWorkspaceLimits | null): WorkspaceLimits {
  if (!record) return {};
  return {
    maxRunsPerAutomationHour: record.maxRunsPerAutomationHour,
    maxRunsPerWorkspaceHour: record.maxRunsPerWorkspaceHour,
    liveRunsPerHost: record.liveRunsPerHost,
    overlap: oneOf(AUTOMATION_OVERLAP_POLICIES, record.overlap),
    staleTtlSeconds: record.staleTtlSeconds,
    missedGraceSeconds: record.missedGraceSeconds,
    maxRunSeconds: record.maxRunSeconds,
  };
}

export interface AutomationOverrides {
  maxRunsPerHour: number | null;
  overlap: AutomationOverlapPolicy | null;
}

export const DEFAULT_PLATFORM_LIMITS: PlatformLimits = {
  defaults: {
    maxRunsPerAutomationHour: 10,
    maxRunsPerWorkspaceHour: 100,
    liveRunsPerHost: 2,
    overlap: 'skip',
    staleTtlSeconds: Duration.hours(1).toSeconds(),
    missedGraceSeconds: Duration.minutes(15).toSeconds(),
    maxRunSeconds: Duration.hours(1).toSeconds(),
    diskFloorBytes: 5 * 1024 ** 3,
  },
  ceilings: {
    maxRunsPerAutomationHour: 60,
    maxRunsPerWorkspaceHour: 500,
    liveRunsPerHost: 20,
    staleTtlSeconds: Duration.days(1).toSeconds(),
    maxRunSeconds: Duration.hours(6).toSeconds(),
  },
};

function tightest(ceiling: number, ...values: (number | null | undefined)[]): number {
  let value = ceiling;
  for (const candidate of values) {
    if (typeof candidate === 'number' && candidate > 0) value = Math.min(value, candidate);
  }
  return value;
}

export function resolveAutomationLimits(
  platform: PlatformLimits,
  workspace: WorkspaceLimits,
  automation: AutomationOverrides,
): AutomationLimits {
  const { defaults, ceilings } = platform;
  return {
    maxRunsPerAutomationHour: tightest(
      ceilings.maxRunsPerAutomationHour,
      workspace.maxRunsPerAutomationHour ?? defaults.maxRunsPerAutomationHour,
      automation.maxRunsPerHour,
    ),
    maxRunsPerWorkspaceHour: tightest(
      ceilings.maxRunsPerWorkspaceHour,
      workspace.maxRunsPerWorkspaceHour ?? defaults.maxRunsPerWorkspaceHour,
    ),
    liveRunsPerHost: tightest(
      ceilings.liveRunsPerHost,
      workspace.liveRunsPerHost ?? defaults.liveRunsPerHost,
    ),
    overlap: automation.overlap ?? workspace.overlap ?? defaults.overlap,
    staleTtlSeconds: tightest(
      ceilings.staleTtlSeconds,
      workspace.staleTtlSeconds ?? defaults.staleTtlSeconds,
    ),
    missedGraceSeconds: workspace.missedGraceSeconds ?? defaults.missedGraceSeconds,
    maxRunSeconds: tightest(
      ceilings.maxRunSeconds,
      workspace.maxRunSeconds ?? defaults.maxRunSeconds,
    ),
    // The deployment's, not a workspace's: the machine's floor is not a preference.
    diskFloorBytes: defaults.diskFloorBytes,
  };
}
