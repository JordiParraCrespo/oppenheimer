import { TraceStep } from '@oppenheimer/design-system-web';
import { Clock } from '@oppenheimer/design-system-web/icons';
import {
  type BotToolStep,
  sessionToOpen,
  stepFailure,
  toolAction,
  wasAsked,
} from '@oppenheimer/frontend-consumer';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { OpenSessionButton } from '../../components/open-session-button';
import { causeText } from '../../lib/cause-text';
import { askedWords } from '../../lib/tool-activity';
import { BotSubagents } from './bot-subagents';
import { viewOf } from './step-views';

/**
 * One finished call of the bot's, drawn by its kind's entry in `STEP_VIEWS`,
 * a failure marked in red with why under it, in the reader's language. A call that is only on a card says
 * what the bot asked to do, never that it did it. A call a system's rate limit
 * stopped is stored as no error, and draws a clock, the system and the time it
 * may be called again. A call that would have asked and ran says why on its
 * line. A `delegate` call that stored its children is their group instead
 * (`BotSubagents`); one that ran none is a step like any other. A call that
 * started or showed a session carries Open session on its own line
 * (`sessionToOpen`).
 */
export function BotTraceStep({ step }: { step: BotToolStep }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const action = toolAction(step);
  const view = viewOf(action);
  const { meta, body } = view.detail(step, t);
  const failure = stepFailure(step);
  const formatTime = (at: Date) => dateFormatter(locale, { timeStyle: 'short' }).format(at);
  const opens = sessionToOpen(step.name, step.sessionId);
  if (step.subagents?.length) {
    return <BotSubagents runs={step.subagents} note={step.allowedBy ?? undefined} />;
  }

  function titleOf() {
    if (!wasAsked(step)) return view.title(t, action);
    const { key, values } = askedWords(step, action);
    return t(key, values);
  }

  function noteOf() {
    if (step.rateLimit) {
      return t('bots.chat.activity.stepLimited', {
        system: step.rateLimit.system,
        time: formatTime(step.rateLimit.resetAt),
      });
    }
    return step.isError ? undefined : (step.allowedBy ?? undefined);
  }

  return (
    <TraceStep
      icon={step.rateLimit ? <Clock /> : (view.stepIcon?.(step, action) ?? view.icon)}
      title={titleOf()}
      target={view.target?.(action)}
      failed={failure ? t('common.chat.tools.failed') : undefined}
      error={failure && causeText(failure, t, formatTime)}
      note={noteOf()}
      meta={failure ? undefined : meta}
      action={opens ? <OpenSessionButton sessionId={opens} /> : undefined}
    >
      {body}
    </TraceStep>
  );
}
