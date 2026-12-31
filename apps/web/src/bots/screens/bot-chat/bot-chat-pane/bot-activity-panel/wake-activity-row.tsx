import { ActivityFeedRow, StatusDot } from '@oppenheimer/design-system-web';
import type { WakeActivity, WakeOutcome } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { OpenSessionButton } from '../../../../components/open-session-button';
import { isWakeFailure, OUTCOME_KEYS } from './lib/wake-outcome';
import { WakeIcon } from './wake-icon';
import { WakeTitle } from './wake-title';

/** How each outcome reads as a dot: waiting amber, working live, told checked, quiet grey. */
const OUTCOME_STATE = {
  waiting: 'waiting',
  working: 'running',
  told: 'completed',
  quiet: 'idle',
  failed: 'failed',
  stopped: 'idle',
  noted: 'completed',
} as const satisfies Record<WakeOutcome, string>;

/**
 * One thing that reached the bot, as the activity feed lists it: its icon
 * and the words its chat line says, its time, what came of it, and Open
 * session for a session. Props only.
 */
export function WakeActivityRow({ item, time }: { item: WakeActivity; time: string }) {
  const { t } = useTranslation();
  const { event } = item;
  return (
    <ActivityFeedRow
      icon={<WakeIcon event={event} />}
      tone={isWakeFailure(event) ? 'danger' : 'default'}
      time={time}
      outcome={
        <StatusDot
          state={OUTCOME_STATE[item.outcome]}
          density="compact"
          pulse={item.outcome === 'working'}
        >
          {t(OUTCOME_KEYS[item.outcome])}
        </StatusDot>
      }
      action={event.kind === 'session' ? <OpenSessionButton sessionId={event.sessionId} /> : null}
    >
      <WakeTitle event={event} />
    </ActivityFeedRow>
  );
}
