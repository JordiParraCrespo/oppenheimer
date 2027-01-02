import { RoutineCard } from '@oppenheimer/design-system-web';
import { Clock, GitPullRequest, Hash, Mail, Webhook } from '@oppenheimer/design-system-web/icons';
import { type BotRoutineEntity, pausedReasonText } from '@oppenheimer/frontend-consumer';
import {
  useGmailConnections,
  useRunBotRoutine,
  useSetBotRoutineEnabled,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotRoutineWebhook } from '../../../../bot-routine-details/bot-routine-webhook';
import { RoutineGmailHealth } from '../../../../bot-routine-details/routine-gmail-health';
import { RoutineRecentRuns } from '../../../../bot-routine-details/routine-recent-runs';
import { DeleteBotRoutineDialog } from '../../../../dialogs/delete-bot-routine';
import { EditBotRoutineDialog } from '../../../../dialogs/edit-bot-routine/edit-bot-routine';
import { routineMoment, routineWhen } from '../../../../lib/routine-text';

/** A routine's glyph, by what wakes it first. */
const ROUTINE_ICONS = {
  schedule: <Clock />,
  github: <GitPullRequest />,
  gmail: <Mail />,
  webhook: <Webhook />,
  slack: <Hash />,
} as const;

/**
 * One routine as a card: its switch, Run now, Edit and Delete. Edit opens a
 * dialog to change its name and prompt by hand; when it runs is still the
 * chat's, and the dialog sends you there for it. Under it, apart from each
 * other: how the Gmail accounts it waits on are doing (read only when it
 * watches one), and its recent runs with their reports and notices.
 */
export function BotRoutineRow({ botId, routine }: { botId: string; routine: BotRoutineEntity }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const toggle = useSetBotRoutineEnabled();
  const run = useRunBotRoutine();
  const [first] = routine.triggers;
  const watched = routine.watchedGmailConnectionIds;
  const gmail = useGmailConnections({ enabled: watched.length > 0 });
  const moment = (at: Date) => routineMoment(at, locale);

  return (
    <div className="flex flex-col gap-2">
      <RoutineCard
        name={routine.name}
        icon={first ? ROUTINE_ICONS[first.source] : <Clock />}
        trigger={routineWhen(routine, locale, t)}
        prompt={routine.prompt}
        last={
          routine.lastRun
            ? routineMoment(routine.lastRun.createdAt, locale)
            : t('bots.settings.routines.never')
        }
        next={routine.nextRunAt ? routineMoment(routine.nextRunAt, locale) : undefined}
        active={!routine.isPaused}
        onActiveChange={(enabled) => toggle.mutate({ id: botId, routineId: routine.id, enabled })}
        running={routine.isRunning || run.isPending}
        onRun={() =>
          run.mutate({ id: botId, routineId: routine.id, idempotencyKey: crypto.randomUUID() })
        }
        onEdit={() => setEditing(true)}
        onDelete={() => setDeleting(true)}
        details={
          watched.length > 0 || routine.recentRuns.length > 0 ? (
            <>
              {gmail.data ? (
                <RoutineGmailHealth
                  connectionIds={watched}
                  connections={gmail.data}
                  moment={moment}
                />
              ) : null}
              <ErrorAlert
                error={gmail.error}
                fallback={t('bots.settings.routines.health.loadFailed')}
              />
              <RoutineRecentRuns runs={routine.recentRuns} moment={moment} />
            </>
          ) : undefined
        }
        labels={{
          active: t('bots.settings.routines.switch', { name: routine.name }),
          pause: t('bots.settings.routines.pause'),
          resume: t('bots.settings.routines.resume'),
          run: t('bots.settings.routines.run'),
          running: t('bots.settings.routines.running'),
          edit: t('bots.settings.routines.edit'),
          delete: t('bots.settings.routines.delete'),
          last: t('bots.settings.routines.last'),
          next: t('bots.settings.routines.next'),
          more: t('bots.settings.routines.more'),
          less: t('bots.settings.routines.less'),
        }}
      />
      {routine.pausedForAReason ? (
        <p className="text-sm text-fg-muted" data-testid="routine-paused-reason">
          {pausedReasonText(routine.pausedReason, t)}
        </p>
      ) : null}
      {routine.hasWebhookTrigger ? <BotRoutineWebhook botId={botId} routine={routine} /> : null}
      <ErrorAlert
        error={toggle.error}
        fallback={t('bots.settings.routines.switchFailed')}
        onDismiss={() => toggle.reset()}
      />
      <ErrorAlert
        error={run.error}
        fallback={t('bots.settings.routines.runFailed')}
        onDismiss={() => run.reset()}
      />
      {editing ? (
        <EditBotRoutineDialog botId={botId} routine={routine} onClose={() => setEditing(false)} />
      ) : null}
      {deleting ? (
        <DeleteBotRoutineDialog
          botId={botId}
          routineId={routine.id}
          name={routine.name}
          confirmLabel={t('bots.settings.routines.delete')}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </div>
  );
}
