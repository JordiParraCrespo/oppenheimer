import { type BotRoutineEntity, pausedReasonText } from '@oppenheimer/frontend-consumer';
import { useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { routineMoment } from '../lib/routine-text';
import { BotRoutineWebhook } from './bot-routine-webhook';
import { RoutineGmailWatch } from './routine-gmail-watch';
import { RoutineRecentRuns } from './routine-recent-runs';

/**
 * What a routine has to say beyond its name and when it runs: why it is
 * paused, its webhook, how the Gmail accounts it waits on are doing,
 * and its recent runs. Each only where there is one.
 */
export function BotRoutineDetails({ routine }: { routine: BotRoutineEntity }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const watched = routine.watchedGmailConnectionIds;
  const moment = (at: Date) => routineMoment(at, locale);

  return (
    <>
      {routine.pausedForAReason ? <p>{pausedReasonText(routine.pausedReason, t)}</p> : null}
      {routine.hasWebhookTrigger ? (
        <BotRoutineWebhook botId={routine.botId} routine={routine} />
      ) : null}
      {watched.length > 0 ? <RoutineGmailWatch connectionIds={watched} moment={moment} /> : null}
      <RoutineRecentRuns runs={routine.recentRuns} moment={moment} />
    </>
  );
}
