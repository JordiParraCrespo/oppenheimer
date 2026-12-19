import { ActivityFeedRow, StatusDot } from '@oppenheimer/design-system-web';
import {
  AlarmClock,
  Brain,
  CircleAlert,
  CircleCheck,
  Eye,
  GitMerge,
  GitPullRequest,
  Hand,
  ListTodo,
  Repeat,
  Target,
  Terminal,
} from '@oppenheimer/design-system-web/icons';
import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { OpenSessionButton } from '@/features/bots/components/open-session-button';
import { WakeTitle } from '@/features/bots/components/wake-title';
import { isJobFailure } from '@/features/bots/lib/job-event';
import type { WakeActivity, WakeOutcome } from '@/features/bots/lib/wake-activity';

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

function iconOf(event: BotMessageEvent): ReactNode {
  switch (event.kind) {
    case 'session':
      if (event.state === 'requires_action') return <Hand />;
      if (event.state === 'failed') return <CircleAlert />;
      return event.state === 'completed' ? <CircleCheck /> : <Eye />;
    case 'pull_request':
      if (event.event === 'check_failed') return <CircleAlert />;
      return event.event === 'pr_merged' ? <GitMerge /> : <GitPullRequest />;
    case 'check_back':
      return <Eye />;
    case 'routine':
      return <AlarmClock />;
    case 'task':
      return <ListTodo />;
    case 'dream':
      return <Brain />;
    case 'loop':
      return <Repeat />;
    case 'goal':
      return <Target />;
    case 'job':
      return event.state === 'succeeded' ? <Terminal /> : <CircleAlert />;
    default:
      return null;
  }
}

function isFailure(event: BotMessageEvent): boolean {
  return (
    (event.kind === 'session' && event.state === 'failed') ||
    (event.kind === 'pull_request' && event.event === 'check_failed') ||
    (event.kind === 'job' && isJobFailure(event))
  );
}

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
      icon={iconOf(event)}
      tone={isFailure(event) ? 'danger' : 'default'}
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

/** What came of it, in words. */
const OUTCOME_KEYS = {
  waiting: 'bots.chat.panel.feed.outcome.waiting',
  working: 'bots.chat.panel.feed.outcome.working',
  told: 'bots.chat.panel.feed.outcome.told',
  quiet: 'bots.chat.panel.feed.outcome.quiet',
  failed: 'bots.chat.panel.feed.outcome.failed',
  stopped: 'bots.chat.panel.feed.outcome.stopped',
  noted: 'bots.chat.panel.feed.outcome.noted',
} as const satisfies Record<WakeOutcome, string>;
