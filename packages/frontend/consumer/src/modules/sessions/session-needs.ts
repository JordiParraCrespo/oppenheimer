import type { SessionEntity } from './session.entity';

/**
 * The sidebar row's dot, as the bots draw theirs: amber while the session
 * waits on the reader, blue once it is ready for review; none otherwise.
 */
export function attentionFor(session: SessionEntity): 'needs-you' | 'done' | undefined {
  if (session.isClosing || session.isProvisioning) return undefined;
  if (session.state === 'waiting-on-you') return 'needs-you';
  if (session.state === 'ready-for-review') return 'done';
  return undefined;
}

/** Why the agent says it waits, under `sessions.session.agentReport`. */
export type AgentReportWord = 'permission' | 'question' | 'auth' | 'error';

function reportWord(report: NonNullable<SessionEntity['agentReport']>): AgentReportWord | null {
  if (report.state === 'error') return 'error';
  return report.state === 'blocked' ? report.kind : null;
}

/**
 * What the session's bar adds after its state word when the agent itself
 * said what it is doing (OSC 7501): why it is blocked, or that its turn
 * ended in an error, and its own message. Nothing for a session that is
 * not up, or whose state was read off its screen.
 */
export function agentNoteFor(
  session: SessionEntity,
): { word: AgentReportWord | null; message: string | null } | null {
  const report = session.agentReport;
  if (!report || !session.isLive || session.isClosing) return null;
  const word = reportWord(report);
  if (!word && !report.message) return null;
  return { word, message: report.message };
}
