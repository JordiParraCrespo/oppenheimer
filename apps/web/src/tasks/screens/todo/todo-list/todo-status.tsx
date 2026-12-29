import { StatusDot, TaskSessionChip } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { SESSION_STATUS } from '../../../lib/session-state';
import type { TodoStatus as Status } from './lib/todo-status';

/**
 * Where a row's task stands (`todoStatusOf`): the session its place names, as
 * a chip that opens it, or a dot.
 */
export function TodoStatus({
  status,
  onOpenSession,
}: {
  status: Status;
  onOpenSession: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  if (status.kind === 'session') {
    const { session } = status.session;
    return (
      <TaskSessionChip
        state={SESSION_STATUS[status.session.state]}
        word={t(status.label)}
        name={session.name}
        aria-label={t('tasks.card.openSession', { name: session.name })}
        className="w-auto max-w-56 shrink"
        onClick={() => onOpenSession(session.id)}
      />
    );
  }
  return (
    <StatusDot state={status.state} density="compact" className="shrink-0 text-sm text-fg-muted">
      {t(status.label)}
    </StatusDot>
  );
}
