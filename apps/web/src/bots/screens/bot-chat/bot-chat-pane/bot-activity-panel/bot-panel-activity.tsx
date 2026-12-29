import {
  ActivityPanelMore,
  ActivityPanelRow,
  ActivityPanelSection,
  ActivityPanelText,
  Button,
  useNow,
} from '@oppenheimer/design-system-web';
import { AlarmClock, Eye, Hourglass, LoaderCircle } from '@oppenheimer/design-system-web/icons';
import {
  nextInstantText,
  sessionsOfBot,
  wakeActivityOf,
  wakesNow,
} from '@oppenheimer/frontend-consumer';
import {
  useBotConversation,
  useBotFollowUps,
  useBotNextRoutines,
  useSessions,
} from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { Duration } from '@oppenheimer/shared/time';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { routineWhen } from '../../../../lib/routine-text';
import { BotPanelSessions } from './bot-panel-sessions';
import { shortWhen } from './lib/short-when';
import { isWakeFailure, OUTCOME_KEYS } from './lib/wake-outcome';
import { WakeIcon } from './wake-icon';
import { WakeTitle } from './wake-title';

const MINUTE = Duration.minutes(1).toMilliseconds();

/** The latest things drawn; the feed has them all. */
const LATEST = 4;

/** The newest active follow-ups the Watching section names; it counts the rest. */
// Bounded: three are named and the API's total counts the rest, which the feed lists
const WATCHED = { status: 'active', limit: 3 } as const;

/**
 * What the bot is doing and what happened under the hood: Now (a wake
 * running, or waiting behind your conversation), its open sessions (each
 * opening beside the chat), its routines by when they run next, the latest
 * things that reached it (a session's opens it, the others the feed) and
 * what it promised to check back on. Each section is left out when it has
 * nothing to say. It reads the chat's own conversation, and draws nothing of
 * a read until it lands: the chat beside it is the page's loading.
 */
export function BotPanelActivity({
  botId,
  onOpenFeed,
  onOpenSession,
}: {
  botId: string;
  onOpenFeed: () => void;
  onOpenSession: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = useNow(MINUTE);
  const conversation = useBotConversation(botId);
  const sessionsRead = useSessions({ select: (all) => sessionsOfBot(all, botId) });
  const followUpsRead = useBotFollowUps(botId, WATCHED);
  const routinesRead = useBotNextRoutines(botId);
  // A read that failed is said where its section stands, never drawn as an empty one.
  const failed = sessionsRead.error ?? followUpsRead.error ?? routinesRead.error;
  // The conversation is null until it lands, so a read on its way is never drawn as empty either.
  const landed = conversation && sessionsRead.data && followUpsRead.data && routinesRead.data;

  const sessions = sessionsRead.data ?? [];
  const items = conversation ? wakeActivityOf(conversation) : [];
  const live = wakesNow(items);
  const watched = followUpsRead.data?.followUps ?? [];
  const unnamed = (followUpsRead.data?.total ?? 0) - watched.length;
  // The API picks and orders them: the soonest first, then the paused ones.
  const scheduled = routinesRead.data?.items ?? [];
  const routines = routinesRead.data?.total ?? 0;
  const today = dateFormatter(locale, { hour: 'numeric', minute: '2-digit' });
  const other = dateFormatter(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const when = (date: Date) => shortWhen(date, now, today, other);

  return (
    <>
      {live.working || live.waiting > 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.now')}>
          {live.working ? (
            <ActivityPanelRow icon={<LoaderCircle className="motion-safe:animate-spin" />}>
              {t('bots.chat.panel.working')}
            </ActivityPanelRow>
          ) : null}
          {live.waiting > 0 ? (
            <ActivityPanelRow icon={<Hourglass />} onClick={onOpenFeed}>
              {t('bots.chat.panel.waiting', { count: live.waiting })}
            </ActivityPanelRow>
          ) : null}
        </ActivityPanelSection>
      ) : null}
      {sessions.length > 0 ? (
        <BotPanelSessions sessions={sessions} when={when} onOpen={onOpenSession} />
      ) : null}
      {scheduled.length > 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.routineCount', { count: routines })}>
          {scheduled.map((routine) => (
            <ActivityPanelRow
              key={routine.id}
              icon={<AlarmClock />}
              note={
                routine.isPaused || !routine.nextRunAt
                  ? t('bots.chat.panel.paused')
                  : nextInstantText(routine.nextRunAt, now, locale, t)
              }
              detail={routineWhen(routine, locale, t)}
            >
              {routine.name}
            </ActivityPanelRow>
          ))}
          <ActivityPanelMore
            render={<Link to="/bots/$botId/settings/routines" params={{ botId }} />}
          >
            {t('bots.chat.panel.allRoutines')}
          </ActivityPanelMore>
        </ActivityPanelSection>
      ) : null}
      {items.length > 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.latest')}>
          {items.slice(0, LATEST).map(({ message, event, outcome }) => (
            <ActivityPanelRow
              key={message.id}
              icon={<WakeIcon event={event} />}
              tone={isWakeFailure(event) ? 'danger' : 'default'}
              note={t(OUTCOME_KEYS[outcome])}
              detail={when(message.createdAt)}
              onClick={() =>
                event.kind === 'session' ? onOpenSession(event.sessionId) : onOpenFeed()
              }
            >
              <WakeTitle event={event} />
            </ActivityPanelRow>
          ))}
          <ActivityPanelMore onClick={onOpenFeed}>
            {t('bots.chat.panel.allActivity')}
          </ActivityPanelMore>
        </ActivityPanelSection>
      ) : null}
      {watched.length > 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.watching')}>
          {watched.map((followUp) => (
            <ActivityPanelRow
              key={followUp.id}
              icon={<Eye />}
              detail={followUp.nextCheckAt ? when(followUp.nextCheckAt) : null}
            >
              <span title={followUp.target}>{followUp.target}</span>
            </ActivityPanelRow>
          ))}
          {unnamed > 0 ? (
            <ActivityPanelText>
              {t('bots.chat.panel.watchingMore', { count: unnamed })}
            </ActivityPanelText>
          ) : null}
        </ActivityPanelSection>
      ) : null}
      {failed ? (
        <ActivityPanelSection label={t('bots.chat.panel.label')}>
          <ErrorAlert
            error={failed}
            fallback={t('bots.chat.panel.loadFailed')}
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (sessionsRead.error) void sessionsRead.refetch();
                  if (followUpsRead.error) void followUpsRead.refetch();
                  if (routinesRead.error) void routinesRead.refetch();
                }}
              >
                {t('common.retry')}
              </Button>
            }
          />
        </ActivityPanelSection>
      ) : null}
      {landed &&
      !failed &&
      sessions.length === 0 &&
      items.length === 0 &&
      watched.length === 0 &&
      scheduled.length === 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.label')}>
          <ActivityPanelText>{t('bots.chat.panel.feed.empty')}</ActivityPanelText>
        </ActivityPanelSection>
      ) : null}
    </>
  );
}
