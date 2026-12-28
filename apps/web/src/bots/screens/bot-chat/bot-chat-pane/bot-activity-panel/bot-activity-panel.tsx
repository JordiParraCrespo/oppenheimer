import {
  ActivityPanel,
  ActivityPanelRow,
  ActivityPanelSection,
  ActivityPanelText,
  Button,
  useNow,
} from '@oppenheimer/design-system-web';
import {
  AlarmClock,
  Brain,
  CircleAlert,
  CircleCheck,
  Eye,
  GitMerge,
  GitPullRequest,
  Hand,
  Hourglass,
  LoaderCircle,
  Terminal,
} from '@oppenheimer/design-system-web/icons';
import {
  type WakeSummary,
  wakeActivityOf,
  wakeSummaryOf,
  wakesNow,
} from '@oppenheimer/frontend-consumer';
import {
  useBotConversation,
  useBotFollowUps,
  useBotNextRoutines,
} from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { Duration } from '@oppenheimer/shared/time';
import type * as React from 'react';
import { useTranslation } from 'react-i18next';
import { shortWhen } from './lib/short-when';

const MINUTE = Duration.minutes(1).toMilliseconds();

/** The summary's counts in the order the rows say them, those with none left out. */
const SUMMARY_KEYS = {
  sessionsNeedInput: 'bots.chat.panel.sessionsNeedInput',
  jobsFailed: 'bots.chat.panel.jobsFailed',
  merged: 'bots.chat.panel.merged',
  sessionsDone: 'bots.chat.panel.sessionsDone',
  pullRequests: 'bots.chat.panel.pullRequests',
  checkBacks: 'bots.chat.panel.checkBacks',
  routineRuns: 'bots.chat.panel.routineRuns',
  jobsDone: 'bots.chat.panel.jobsDone',
  other: 'bots.chat.panel.other',
} as const satisfies Record<keyof WakeSummary, string>;
const SUMMARY_ORDER = Object.keys(SUMMARY_KEYS) as (keyof WakeSummary)[];

const SUMMARY_ICONS = {
  sessionsNeedInput: <Hand />,
  jobsFailed: <CircleAlert />,
  merged: <GitMerge />,
  sessionsDone: <CircleCheck />,
  pullRequests: <GitPullRequest />,
  checkBacks: <Eye />,
  routineRuns: <AlarmClock />,
  jobsDone: <Terminal />,
  other: <Brain />,
} as const satisfies Record<keyof WakeSummary, React.ReactNode>;

/** The Activity section's rows at most: the last one sums up the rest. */
const SUMMARY_ROWS = 3;

/** The newest active follow-ups the Watching section names; it counts the rest. */
// Bounded: three are named and the API's total counts the rest, which the feed lists
const WATCHED = { status: 'active', limit: 3 } as const;

/**
 * What the bot is doing and what happened under the hood, beside its chat:
 * Now (a wake running, or waiting
 * behind your conversation), Activity (the last day summed up, opening the
 * feed), Watching (what it promised to check back on) and Routines (the two
 * that run next, and how many more). Each section is left out when it has nothing to say. It reads
 * the chat's own conversation, its follow-ups and its routines, and draws
 * nothing of a read until it lands: the chat beside it is the page's loading.
 */
export function BotActivityPanel({ botId, onOpenFeed }: { botId: string; onOpenFeed: () => void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = useNow(MINUTE);
  const conversation = useBotConversation(botId);
  const followUpsRead = useBotFollowUps(botId, WATCHED);
  const routinesRead = useBotNextRoutines(botId);
  // A read that failed is said where its section stands, never drawn as an empty one.
  const failed = followUpsRead.error ?? routinesRead.error;
  // The conversation is null until it lands, so a read on its way is never drawn as empty either.
  const landed = conversation && followUpsRead.data && routinesRead.data;

  const items = conversation ? wakeActivityOf(conversation) : [];
  const live = wakesNow(items);
  const summary = wakeSummaryOf(items, now);
  const kinds = SUMMARY_ORDER.filter((key) => summary[key] > 0);
  const shown = kinds.length > SUMMARY_ROWS ? kinds.slice(0, SUMMARY_ROWS - 1) : kinds;
  const rest = kinds.slice(shown.length).reduce((sum, key) => sum + summary[key], 0);
  const watched = followUpsRead.data?.followUps ?? [];
  const unnamed = (followUpsRead.data?.total ?? 0) - watched.length;
  // The API picks and orders them: the soonest first, then the paused ones.
  const scheduled = routinesRead.data?.items ?? [];
  const unshown = (routinesRead.data?.total ?? 0) - scheduled.length;
  const today = dateFormatter(locale, { hour: 'numeric', minute: '2-digit' });
  const other = dateFormatter(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const when = (date: Date) => shortWhen(date, now, today, other);

  return (
    <ActivityPanel aria-label={t('bots.chat.panel.label')}>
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
      {items.length > 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.activity')}>
          {kinds.length > 0 ? (
            <>
              {shown.map((key) => (
                <ActivityPanelRow key={key} icon={SUMMARY_ICONS[key]} onClick={onOpenFeed}>
                  {t(SUMMARY_KEYS[key], { count: summary[key] })}
                </ActivityPanelRow>
              ))}
              {rest > 0 ? (
                <ActivityPanelRow icon={SUMMARY_ICONS.other} onClick={onOpenFeed}>
                  {t(SUMMARY_KEYS.other, { count: rest })}
                </ActivityPanelRow>
              ) : null}
            </>
          ) : (
            <ActivityPanelRow icon={<Eye />} onClick={onOpenFeed}>
              {t('bots.chat.panel.nothingToday')}
            </ActivityPanelRow>
          )}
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
      {scheduled.length > 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.routines')}>
          {scheduled.map((routine) => (
            <ActivityPanelRow
              key={routine.id}
              icon={<AlarmClock />}
              detail={
                routine.isPaused || !routine.nextRunAt
                  ? t('bots.chat.panel.paused')
                  : when(routine.nextRunAt)
              }
            >
              {routine.name}
            </ActivityPanelRow>
          ))}
          {unshown > 0 ? (
            <ActivityPanelText>
              {t('bots.chat.panel.routinesMore', { count: unshown })}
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
      {landed && !failed && items.length === 0 && watched.length === 0 && scheduled.length === 0 ? (
        <ActivityPanelSection label={t('bots.chat.panel.label')}>
          <ActivityPanelText>{t('bots.chat.panel.feed.empty')}</ActivityPanelText>
        </ActivityPanelSection>
      ) : null}
    </ActivityPanel>
  );
}
