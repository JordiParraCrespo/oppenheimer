import { formatTimeAway, useLocale } from '@oppenheimer/frontend-web';
import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { jobEventText } from '@/features/bots/lib/job-event';

/** A session state's words, as `SessionEventLine` says them. */
const SESSION_KEYS = {
  requires_action: 'bots.chat.event.session.needsInput',
  completed: 'bots.chat.event.session.completed',
  failed: 'bots.chat.event.session.failed',
  cancelled: 'bots.chat.event.session.cancelled',
  expired: 'bots.chat.event.session.expired',
  stalled: 'bots.chat.event.session.stalled',
  progress: 'bots.chat.event.session.progress',
  matched: 'bots.chat.event.session.matched',
  notice: 'bots.chat.event.session.notice',
} as const;

/** What happened on a pull request, as `PullRequestEventLine` says it. */
const PULL_REQUEST_KEYS = {
  check_failed: 'bots.chat.event.pullRequest.check_failed',
  check_passed: 'bots.chat.event.pullRequest.check_passed',
  review: 'bots.chat.event.pullRequest.review',
  comment: 'bots.chat.event.pullRequest.comment',
  pr_merged: 'bots.chat.event.pullRequest.pr_merged',
} as const;

/**
 * A thing that reached the bot, in words: a session's and a pull request's
 * say what their chat lines say. Props only.
 */
export function WakeTitle({ event }: { event: BotMessageEvent }) {
  const { t } = useTranslation();
  const locale = useLocale();
  switch (event.kind) {
    case 'session':
      return event.match
        ? t('bots.chat.event.session.matched', {
            name: event.sessionName,
            pattern: event.match.pattern,
            count: event.match.count,
          })
        : t(SESSION_KEYS[event.state], { name: event.sessionName });
    case 'pull_request':
      return t(PULL_REQUEST_KEYS[event.event], {
        number: event.number,
        repository: event.repository,
      });
    case 'check_back':
      return t('bots.chat.event.checkBack', { about: event.about });
    case 'routine':
      return t('bots.chat.panel.feed.routine', { name: event.name });
    case 'task':
      return t('bots.chat.panel.feed.task', { title: event.title });
    case 'dream':
      return event.activity === 'undone'
        ? t('bots.chat.event.dream.undone', { before: event.factsBefore })
        : t('bots.chat.event.dream.dreamed', {
            before: event.factsBefore,
            after: event.factsAfter,
          });
    case 'job':
      return jobEventText(event, formatTimeAway(event.durationMs, locale), t);
    case 'loop':
      return t('bots.chat.panel.feed.loop', { run: event.run });
    case 'goal':
      return t('bots.chat.panel.feed.goal', { step: event.step });
    default:
      return null;
  }
}
