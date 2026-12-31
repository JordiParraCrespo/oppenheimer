import { TraceEvent } from '@oppenheimer/design-system-web';
import { CircleAlert, Terminal } from '@oppenheimer/design-system-web/icons';
import { isJobFailure } from '@oppenheimer/frontend-consumer';
import { formatTimeAway, useLocale } from '@oppenheimer/frontend-web';
import type { BotJobEvent } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { jobEventText } from '../../lib/job-event';

/**
 * A job the bot started that ended after its turn: "Job build finished in
 * 2m 14s", its command on hover. What it published is the bot's to say.
 */
export function JobEventLine({ event }: { event: BotJobEvent }) {
  const { t } = useTranslation();
  const locale = useLocale();
  return (
    <TraceEvent
      icon={isJobFailure(event) ? <CircleAlert /> : <Terminal />}
      tone={isJobFailure(event) ? 'danger' : 'default'}
      title={
        <span title={event.command}>
          {jobEventText(event, formatTimeAway(event.durationMs, locale), t)}
        </span>
      }
    />
  );
}
