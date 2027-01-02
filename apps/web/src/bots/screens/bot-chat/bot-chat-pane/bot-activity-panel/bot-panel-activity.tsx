import {
  ActivityPanelMore,
  ActivityPanelRow,
  ActivityPanelSection,
  ActivityPanelText,
  Button,
  useNow,
} from '@oppenheimer/design-system-web';
import { Eye, Hourglass, LoaderCircle } from '@oppenheimer/design-system-web/icons';
import { sessionsOfBot, wakeActivityOf, wakesNow } from '@oppenheimer/frontend-consumer';
import {
  useBotConversation,
  useBotFollowUps,
  useSessions,
} from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { Duration } from '@oppenheimer/shared/time';
import { useTranslation } from 'react-i18next';
import { BotPanelSessions } from './bot-panel-sessions';
import { BotPanelTasks } from './bot-panel-tasks/bot-panel-tasks';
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
 * opening beside the chat), its scheduled tasks, which are changed here, the latest
 * things that reached it (a session's opens it, the others the feed) and
 * what it promised to check back on. Each section but the tasks is left out
 * when it has nothing to say. It reads the chat's own conversation, and but for the tasks,
 * which hold their place while they load, draws nothing of a read until it lands: the chat beside it is the page's loading.
 */
export function BotPanelActivity({
  botId,
  onOpenFeed,
  onOpenSession,
  onAskInChat,
}: {
  botId: string;
  onOpenFeed: () => void;
  onOpenSession: (sessionId: string) => void;
  onAskInChat: (words: string) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = useNow(MINUTE);
  const conversation = useBotConversation(botId);
  const sessionsRead = useSessions({ select: (all) => sessionsOfBot(all, botId) });
  const followUpsRead = useBotFollowUps(botId, WATCHED);
  // A read that failed is said where its section stands, never drawn as an empty one.
  const failed = sessionsRead.error ?? followUpsRead.error;
  // The conversation is null until it lands, so a read on its way is never drawn as empty either.
  const landed = conversation && sessionsRead.data && followUpsRead.data;

  const sessions = sessionsRead.data ?? [];
  const items = conversation ? wakeActivityOf(conversation) : [];
  const live = wakesNow(items);
  const watched = followUpsRead.data?.followUps ?? [];
  const unnamed = (followUpsRead.data?.total ?? 0) - watched.length;
  const drawn = [sessions, items, watched].some((rows) => rows.length > 0);
  const nothingYet = landed && !failed && !drawn;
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
      <BotPanelTasks botId={botId} onAskInChat={onAskInChat} />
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
                }}
              >
                {t('common.retry')}
              </Button>
            }
          />
        </ActivityPanelSection>
      ) : null}
      {nothingYet ? (
        <ActivityPanelSection label={t('bots.chat.panel.label')}>
          <ActivityPanelText>{t('bots.chat.panel.feed.empty')}</ActivityPanelText>
        </ActivityPanelSection>
      ) : null}
    </>
  );
}
