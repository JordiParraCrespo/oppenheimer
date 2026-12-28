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
