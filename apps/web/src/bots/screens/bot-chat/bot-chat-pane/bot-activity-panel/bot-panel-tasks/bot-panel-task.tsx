import {
  ActivityPanelActions,
  ActivityPanelRow,
  ActivityPanelUnder,
  Button,
} from '@oppenheimer/design-system-web';
import {
  AlarmClock,
  GitPullRequest,
  Hash,
  Mail,
  Webhook,
} from '@oppenheimer/design-system-web/icons';
import type { BotRoutineEntity } from '@oppenheimer/frontend-consumer';
import { useRunBotRoutine, useSetBotRoutineEnabled } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotRoutineDetails } from '../../../../../bot-routine-details/bot-routine-details';
import { DeleteBotRoutineDialog } from '../../../../../dialogs/delete-bot-routine';
import { EditBotRoutineDialog } from '../../../../../dialogs/edit-bot-routine/edit-bot-routine';
import { taskNextRun, taskNote } from './lib/task-text';

/** A task's glyph, by what wakes it first. */
const TASK_ICONS = {
  schedule: <AlarmClock />,
  github: <GitPullRequest />,
  gmail: <Mail />,
  webhook: <Webhook />,
  slack: <Hash />,
} as const;

/**
 * One scheduled task: its name and when it runs. Pressed, it unfolds what can
 * be done to it, and how it has been going. Edit is a dialog for its name and
 * its instructions; when it runs is the chat's to change, and the dialog
 * starts that message.
 */
export function BotPanelTask({
  task,
  open,
  onOpenChange,
  onDeleted,
  onAskInChat,
}: {
  task: BotRoutineEntity;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
  onAskInChat: (words: string) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const toggle = useSetBotRoutineEnabled();
  const run = useRunBotRoutine();
  const ids = { id: task.botId, routineId: task.id };
  const running = task.isRunning || run.isPending;
  const [first] = task.triggers;
  const closeDialog = () => setDialog(null);

  return (
    <div>
      <ActivityPanelRow
        icon={TASK_ICONS[first?.source ?? 'schedule'] ?? TASK_ICONS.schedule}
        note={taskNote(task, running, locale, t)}
        detail={open ? taskNextRun(task, locale, t) : undefined}
        expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        {task.name}
      </ActivityPanelRow>
      {open ? (
        <ActivityPanelUnder>
          <ActivityPanelActions>
            <Button
              variant="secondary"
              size="sm"
              disabled={running}
              focusableWhenDisabled
              onClick={() => run.mutate({ ...ids, idempotencyKey: crypto.randomUUID() })}
            >
              {t('bots.settings.routines.run')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              pending={toggle.isPending}
              focusableWhenDisabled
              onClick={() => toggle.mutate({ ...ids, enabled: task.isPaused })}
            >
              {task.isPaused
                ? t('bots.settings.routines.resume')
                : t('bots.settings.routines.pause')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setDialog('edit')}>
              {t('bots.chat.panel.tasks.edit')}
            </Button>
            <Button variant="destructive-secondary" size="sm" onClick={() => setDialog('delete')}>
              {t('bots.chat.panel.tasks.delete')}
            </Button>
          </ActivityPanelActions>
          <ErrorAlert
            error={run.error}
            fallback={t('bots.chat.panel.tasks.runFailed')}
            onDismiss={() => run.reset()}
          />
          <ErrorAlert
            error={toggle.error}
            fallback={t('bots.chat.panel.tasks.changeFailed')}
            onDismiss={() => toggle.reset()}
          />
          <BotRoutineDetails routine={task} />
        </ActivityPanelUnder>
      ) : null}
      {dialog === 'edit' ? (
        <EditBotRoutineDialog
          botId={task.botId}
          routine={task}
          onClose={closeDialog}
          onAskInChat={onAskInChat}
        />
      ) : null}
      {dialog === 'delete' ? (
        <DeleteBotRoutineDialog
          botId={task.botId}
          routineId={task.id}
          name={task.name}
          confirmLabel={t('bots.chat.panel.tasks.deleteConfirm')}
          onClose={closeDialog}
          onDeleted={() => {
            closeDialog();
            onDeleted();
          }}
        />
      ) : null}
    </div>
  );
}
