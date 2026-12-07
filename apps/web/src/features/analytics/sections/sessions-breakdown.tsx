import {
  BarList,
  Panel,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import { useSuspenseProjects } from '@oppenheimer/frontend-consumer/react';
import { formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSessionsGroup } from '../hooks/use-analytics-view';
import { SESSIONS_GROUPS, type SessionsGroup } from '../lib/analytics-search';
import { shareOf } from '../lib/analytics-view';

interface Row {
  key: string;
  label: ReactNode;
  sessions: number;
  durationSeconds: number;
  workingSeconds: number | null;
  blockedSeconds: number | null;
  restarts: number;
  pullsFollowed: number;
  attendedSeconds: number;
  costUsd: number | null;
}

/**
 * The range by session, task or project, waited on you first: the bar is the
 * share of the waiting, the line under it the working time, how long it was
 * open, your attended time, its cost, its restarts and the pull requests it
 * followed. A session row opens the session. A session in two tasks counts
 * in both, so task rows are not a split of the whole.
 */
export function SessionsBreakdown({ data, locale }: { data: SessionAnalytics; locale: string }) {
  const { t } = useTranslation();
  const { group, setGroup } = useSessionsGroup();
  // A refetch that fails is not drawn here: the names it last read stay, and a
  // project it never read reads as not found.
  const names = useSuspenseProjects(
    (projects) => new Map(projects.map((project) => [project.id, project.name])),
  ).data;
  const rows = rowsOf(group, data, {
    project: (id) => names.get(id) ?? t('analytics.sessions.breakdown.unnamedProject'),
    session: (id, name) => (
      <Link to="/sessions/$sessionId" params={{ sessionId: id }} className="hover:underline">
        {name || t('analytics.sessions.breakdown.unnamedSession')}
      </Link>
    ),
  });
  const waited = rows.reduce((sum, row) => sum + (row.blockedSeconds ?? 0), 0);
  const time = (seconds: number | null) =>
    seconds === null
      ? t('analytics.sessions.breakdown.notMeasured')
      : formatWorkTime(seconds, locale);
  const detail = (row: Row) =>
    [
      group === 'sessions'
        ? null
        : t('analytics.sessions.breakdown.sessionCount', { count: row.sessions }),
      t('analytics.sessions.breakdown.detail', {
        working: time(row.workingSeconds),
        duration: formatWorkTime(row.durationSeconds, locale),
        attended: formatWorkTime(row.attendedSeconds, locale),
        cost:
          row.costUsd === null
            ? t('analytics.sessions.breakdown.noCost')
            : formatUsd(row.costUsd, locale),
      }),
      row.restarts ? t('analytics.sessions.breakdown.restarts', { count: row.restarts }) : null,
      row.pullsFollowed
        ? t('analytics.sessions.breakdown.pulls', { count: row.pullsFollowed })
        : null,
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <Panel
      title={t(`analytics.sessions.breakdown.${group}`)}
      meta={
        <SegmentedControl
          size="sm"
          value={group}
          onValueChange={(next) => setGroup(next as SessionsGroup)}
          aria-label={t('analytics.sessions.breakdown.label')}
        >
          {SESSIONS_GROUPS.map((value) => (
            <SegmentedControlItem key={value} value={value}>
              {t(`analytics.sessions.breakdown.${value}`)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      }
    >
      {rows.length ? (
        <BarList
          rows={rows.map((row) => ({
            key: row.key,
            label: row.label,
            value: time(row.blockedSeconds),
            share: shareOf(row.blockedSeconds ?? 0, waited),
            detail: detail(row),
          }))}
        />
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.sessions.breakdown.noTasks')}</p>
      )}
    </Panel>
  );
}

function rowsOf(
  group: SessionsGroup,
  data: SessionAnalytics,
  label: { project: (id: string) => string; session: (id: string, name: string) => ReactNode },
): Row[] {
  if (group === 'projects') {
    return data.projects.map((row) => ({
      ...row,
      key: row.projectId,
      label: label.project(row.projectId),
    }));
  }
  if (group === 'tasks') {
    return data.tasks.map((row) => ({ ...row, key: row.taskId, label: row.title }));
  }
  return data.sessions.map((row) => ({
    ...row,
    key: row.sessionId,
    label: label.session(row.sessionId, row.name),
    sessions: 1,
  }));
}
