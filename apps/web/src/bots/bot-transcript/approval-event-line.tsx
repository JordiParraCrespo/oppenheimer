import { TraceEvent } from '@oppenheimer/design-system-web';
import { Check, CircleAlert, OctagonX, X } from '@oppenheimer/design-system-web/icons';
import { sessionToOpen, showsApprovalLine } from '@oppenheimer/frontend-consumer';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import type { BotApprovalEvent } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { OpenSessionButton } from '../components/open-session-button';
import { useToolCallsShownInChat } from '../hooks/use-tool-calls-shown';
import { approvalLineKey } from '../lib/approval-event';
import { causeText } from '../lib/cause-text';

const ICONS: Record<BotApprovalEvent['outcome'], ReactNode> = {
  approved: <Check />,
  denied: <X />,
  stopped: <OctagonX />,
  failed: <CircleAlert />,
};

/**
 * A decided approval as a trace line (the AI Elements export's decided
 * Confirmation): "You approved: Start Claude Code on build-02…" with a
 * check, a red cross for a denial, a red stop sign for one that stopped the
 * turn, a red alert for an approved call that failed; one that started a
 * session carries Open session. An approved call has two lines: the yes
 * ("You approved: …") when it starts, and "Done: …" (or "It failed: …")
 * over the turn that reports it, with why it failed. While the tool calls are hidden, a call
 * that went through draws nothing (`showsApprovalLine`).
 */
export function ApprovalEventLine({ event }: { event: BotApprovalEvent }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const toolCallsShown = useToolCallsShownInChat();
  if (!showsApprovalLine(event, toolCallsShown)) return null;
  const opens = sessionToOpen(event.tool, event.sessionId);

  return (
    <TraceEvent
      icon={ICONS[event.outcome]}
      tone={event.outcome === 'approved' ? 'default' : 'danger'}
      title={t(`bots.chat.event.${approvalLineKey(event)}`, { summary: event.summary })}
      detail={causeText(event, t, (at) => dateFormatter(locale, { timeStyle: 'short' }).format(at))}
      action={opens ? <OpenSessionButton sessionId={opens} /> : undefined}
    />
  );
}
