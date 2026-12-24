import { type TraceOutputLabels, TraceStep } from '@oppenheimer/design-system-web';
import { Clock } from '@oppenheimer/design-system-web/icons';
import type { BotToolStep } from '@oppenheimer/frontend-consumer';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { OpenSessionButton } from '../../components/open-session-button';
import { toolAction } from '../../lib/tool-activity';
import { viewOf } from './step-views';

/**
 * One finished call of the bot's, drawn by its kind's entry in `STEP_VIEWS`,
 * a failure in red. A call a system's rate limit stopped is stored as no
 * error, and draws a clock, the system and the time it may be called again. A
 * call that would have asked and ran says why on its line. A call that
 * started a session carries Open session on its own line.
 */
export function BotTraceStep({ step }: { step: BotToolStep }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const labels: TraceOutputLabels = {
    raw: t('bots.chat.activity.rawOutput'),
    more: (count) => t('bots.chat.activity.moreLines', { count }),
    full: t('bots.chat.activity.fullLines'),
    less: t('bots.chat.activity.lessOutput'),
  };
  const action = toolAction(step);
  const view = viewOf(action);
  const { meta, body } = view.detail(step, t, labels);

  function metaOf() {
    if (step.rateLimit) {
      return t('bots.chat.activity.stepLimited', {
        system: step.rateLimit.system,
        time: dateFormatter(locale, { timeStyle: 'short' }).format(step.rateLimit.resetAt),
      });
    }
    if (step.isError) return t('bots.chat.activity.stepFailed');
    return meta ?? step.allowedBy ?? undefined;
  }

  return (
    <TraceStep
      icon={step.rateLimit ? <Clock /> : view.icon}
      {...view.title(t, action)}
      meta={metaOf()}
      tone={step.isError ? 'danger' : 'default'}
      action={step.sessionId ? <OpenSessionButton sessionId={step.sessionId} /> : undefined}
    >
      {body}
    </TraceStep>
  );
}
