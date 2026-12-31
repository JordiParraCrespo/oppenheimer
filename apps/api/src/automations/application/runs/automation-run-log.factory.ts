import { loggedError } from '@oppenheimer/backend-core';
import type { AutomationRunTargetKind } from '../../domain/automation.types';

/**
 * The structured records the run handlers hand their logger, one builder per
 * event. Each takes only the operational fields it names, so the error, the
 * run's prompt or any vendor payload cannot ride along into the log.
 */

export interface RunRefusedAtDispatchLog {
  message: 'An automation run was refused at dispatch';
  runId: string;
  target: AutomationRunTargetKind;
  code: string | undefined;
}

export function runRefusedAtDispatchLog(fields: {
  runId: string;
  target: AutomationRunTargetKind;
  code: string | undefined;
}): RunRefusedAtDispatchLog {
  return {
    message: 'An automation run was refused at dispatch',
    runId: fields.runId,
    target: fields.target,
    code: fields.code,
  };
}

export interface RunLimitStopFailedLog {
  message: 'A run past its limit could not be stopped';
  runId: string;
  code: string;
}

export function runLimitStopFailedLog(fields: {
  runId: string;
  code: string;
}): RunLimitStopFailedLog {
  return {
    message: 'A run past its limit could not be stopped',
    runId: fields.runId,
    code: fields.code,
  };
}

/** Why the sweep left a run past its limit alone: there is nobody to stop it as. */
export type RunLimitSkipReason = 'automation_gone' | 'owner_left';

export interface RunLimitSkippedLog {
  message: 'A run past its limit was left running';
  runId: string;
  reason: RunLimitSkipReason;
}

export function runLimitSkippedLog(fields: {
  runId: string;
  reason: RunLimitSkipReason;
}): RunLimitSkippedLog {
  return {
    message: 'A run past its limit was left running',
    runId: fields.runId,
    reason: fields.reason,
  };
}

export interface RunLimitStopErroredLog {
  message: 'Stopping a run past its limit failed';
  runId: string;
  error: ReturnType<typeof loggedError>;
}

export function runLimitStopErroredLog(fields: {
  runId: string;
  error: unknown;
}): RunLimitStopErroredLog {
  return {
    message: 'Stopping a run past its limit failed',
    runId: fields.runId,
    error: loggedError(fields.error),
  };
}
