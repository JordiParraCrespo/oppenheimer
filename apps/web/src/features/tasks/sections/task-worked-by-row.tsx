import { BotAvatar, Button } from '@oppenheimer/design-system-web';
import { MessageCircle } from '@oppenheimer/design-system-web/icons';
import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import { useBots, useSessionsById } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { botChatDestination } from '@/lib/nav';
import { TASK_DIALOG_CHIP, TaskDialogListRow } from '../components/task-dialog-list-row';
import { botsWorking } from '../lib/worked-by';

/**
 * The task dialog's Worked by row, above Sessions: each bot working the
 * task, opening its chat inside Plan. The chat is where the bot says what it
 * did and asks what it needs; the sessions below stay the way to the code.
 * It reads the task's own sessions, closed ones included, so a bot stays
 * named once its session is closed. Absent when no bot is on the task; a
 * read that failed is said here with Retry, never drawn as no bot.
 */
export function TaskWorkedByRow({ task }: { task: TaskEntity }) {
  const { t } = useTranslation();
  const linked = useSessionsById(task.sessions.map((link) => link.sessionId));
  const bots = useBots({ select: (rows) => new Map(rows.map((row) => [row.id, row])) });
  const needsBots = [...linked.sessions.values()].some((session) => session.botId);
  const error = linked.error ?? (needsBots ? bots.error : null);
  const working = bots.data ? botsWorking(task, linked.sessions, bots.data) : [];
  if (working.length === 0 && !error) return null;

  return (
    <TaskDialogListRow label={t('tasks.dialog.workedBy')}>
      {working.map((bot) => {
        const chat = botChatDestination('plan', bot.id);
        return (
          <div key={bot.id} className={TASK_DIALOG_CHIP}>
            <BotAvatar option={{ initials: bot.initials }} size={20} face={bot.face} />
            <span className="min-w-0 flex-1 truncate text-fg">{bot.name}</span>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('tasks.dialog.openChatWith', { name: bot.name })}
              render={<Link to={chat.to} params={chat.params} />}
            >
              <MessageCircle />
              {t('tasks.dialog.openChat')}
            </Button>
          </div>
        );
      })}
      <ErrorAlert
        error={error}
        fallback={t('tasks.dialog.workedByFailed')}
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              linked.refetch();
              if (bots.isError) void bots.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        }
      />
    </TaskDialogListRow>
  );
}
