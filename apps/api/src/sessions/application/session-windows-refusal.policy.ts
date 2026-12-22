import { AppError } from '@oppenheimer/backend-core';
import type { SessionTerminalWindow } from '@oppenheimer/shared';
import { SessionErrors } from '../domain/sessions.errors';
import { SessionWindowMapper } from '../session-window.mapper';
import {
  SessionFoldersTimedOutError,
  SessionHostOfflineError,
  SessionWindowAgentUnsupportedByRunnerError,
  SessionWindowsUnsupportedByRunnerError,
} from './session-errors.factory';
import type { SessionWindowOpenOutcome } from './session-windows.port';

/** The runner's `SESS_001`: no such session or window on the host. */
const RUNNER_NOT_FOUND = 'SESS_001';

/**
 * The windows a host answered an open or a close with, or the problem for why
 * there are none. Total over the runner's codes: `SESS_001` is a window (or
 * session) the host does not hold, and any other refusal is `SESSIONS_059`
 * with the runner's code kept as `upstreamCode`, so a code a later runner adds
 * is still a documented problem. Not reaching the host is `SESSIONS_016`, a
 * runner too old to answer `SESSIONS_056`, one too old to start a second
 * agent `SESSIONS_060`, no answer in time `SESSIONS_031`.
 */
export function changedOrThrow(
  outcome: SessionWindowOpenOutcome,
  hostId: string,
): { windows: SessionTerminalWindow[]; opened?: number } {
  switch (outcome.kind) {
    case 'listed':
      return {
        windows: outcome.windows.map(SessionWindowMapper.toResponse),
        ...(outcome.opened !== undefined ? { opened: outcome.opened } : {}),
      };
    case 'host_offline':
      throw new SessionHostOfflineError({
        detail: `Host ${hostId} holds no link right now`,
      });
    case 'not_supported':
      throw new SessionWindowsUnsupportedByRunnerError({
        detail: `Update the runner on host ${hostId} to open terminals in a session`,
      });
    case 'agent_not_supported':
      throw new SessionWindowAgentUnsupportedByRunnerError({
        detail: `Update the runner on host ${hostId} to start a second agent in a session`,
      });
    case 'timed_out':
      throw new SessionFoldersTimedOutError({
        detail: `Host ${hostId} did not answer in time`,
      });
    case 'failed':
      throw new AppError(
        outcome.code === RUNNER_NOT_FOUND
          ? SessionErrors.WINDOW_NOT_FOUND
          : SessionErrors.WINDOW_REFUSED,
        {
          detail: outcome.detail ?? `Host ${hostId} refused`,
          extensions: { upstreamCode: outcome.code },
        },
      );
  }
}
