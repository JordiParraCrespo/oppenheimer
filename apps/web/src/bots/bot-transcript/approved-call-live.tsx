import { Trace, TraceStep } from '@oppenheimer/design-system-web';
import { Wrench } from '@oppenheimer/design-system-web/icons';
import { type RunningApprovedCall } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { BotTurnClock } from './bot-turn-clock';

/**
 * An approved call while it runs: "Running: Archive 25 threads…" with its
 * clock, under the bot's "on it", until the turn that reports it lands.
 */
export function ApprovedCallLive({ call }: { call: RunningApprovedCall }) {
  const { t } = useTranslation();
  return (
    <Trace>
      <TraceStep
        live
        icon={<Wrench />}
        title={t('bots.chat.event.running', { summary: call.summary })}
        meta={<BotTurnClock since={call.since} />}
      />
    </Trace>
  );
}
