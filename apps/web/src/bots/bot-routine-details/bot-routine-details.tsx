import { type BotRoutineEntity, pausedReasonText } from '@oppenheimer/frontend-consumer';
import { useGmailConnections } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { routineMoment } from '../lib/routine-text';
import { BotRoutineWebhook } from './bot-routine-webhook';
import { RoutineGmailHealth } from './routine-gmail-health';
import { RoutineRecentRuns } from './routine-recent-runs';

/**
 * What a routine has to say beyond its name and when it runs: why it is
 * paused, its webhook, how the Gmail accounts it waits on are doing (read
 * only when it watches one), and its recent runs. Each only where there is one.
 */
export function BotRoutineDetails({ routine }: { routine: BotRoutineEntity }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const watched = routine.watchedGmailConnectionIds;
  const gmail = useGmailConnections({ enabled: watched.length > 0 });
  const moment = (at: Date) => routineMoment(at, locale);

  return (
    <>
      {routine.pausedForAReason ? <p>{pausedReasonText(routine.pausedReason, t)}</p> : null}
      {routine.hasWebhookTrigger ? (
        <BotRoutineWebhook botId={routine.botId} routine={routine} />
      ) : null}
      {gmail.data && watched.length > 0 ? (
        <RoutineGmailHealth connectionIds={watched} connections={gmail.data} moment={moment} />
      ) : null}
      <ErrorAlert error={gmail.error} fallback={t('bots.settings.routines.health.loadFailed')} />
      <RoutineRecentRuns runs={routine.recentRuns} moment={moment} />
    </>
  );
}
