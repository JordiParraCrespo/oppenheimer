import type {
  AutomationRunStatus,
  RoutineNoticeOutcome,
  RoutineRunReport,
} from '@oppenheimer/shared/automations';

/**
 * What a routine run's bot turn kept, as the read model finds it in the turn's
 * messages: whether it left words, and whether a `notify` call was stored or
 * refused. Never the words or the notice's text.
 */
export interface RoutineTurnTrace {
  said: boolean;
  noticeSent: boolean;
  noticeFailed: boolean;
}

/**
 * How a routine's run ended for the person, apart from whether it ran:
 * a completed turn is `replied` or `quiet`, and the notices it sent are their
 * own outcome, so a quiet turn that notified and a reply whose notice was
 * refused each read as what they were. A notice is `sent` once one was stored;
 * `failed` only when every one tried was refused, so a failed notice is never
 * drawn as delivered. A run that is not a bot turn's, or has not ended, has
 * neither.
 */
export function routineRunReportOf(
  status: AutomationRunStatus,
  trace: RoutineTurnTrace | null,
): { report: RoutineRunReport | null; notice: RoutineNoticeOutcome | null } {
  if (!trace) return { report: null, notice: null };
  const notice = noticeOf(trace);
  if (status !== 'completed') return { report: null, notice };
  return { report: trace.said ? 'replied' : 'quiet', notice };
}

function noticeOf(trace: RoutineTurnTrace): RoutineNoticeOutcome | null {
  if (trace.noticeSent) return 'sent';
  return trace.noticeFailed ? 'failed' : null;
}
