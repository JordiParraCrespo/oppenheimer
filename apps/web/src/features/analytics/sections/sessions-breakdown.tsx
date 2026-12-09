import {
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRow,
  Panel,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import { useSuspenseProjects } from '@oppenheimer/frontend-consumer/react';
import { formatPoints, formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsPager } from '../components/analytics-pager';
import { useAnalyticsPage } from '../hooks/use-analytics-page';
import { useSessionsGroup } from '../hooks/use-analytics-view';
import { pageOf } from '../lib/analytics-page';
import { SESSIONS_GROUPS, type SessionsGroup } from '../lib/analytics-search';
import { breakdownRows } from '../lib/analytics-view';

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

/** The table's first column, named for what a row is. */
const GROUP_LABEL = { sessions: 'session', tasks: 'task', projects: 'project' } as const;

/**
 * The range by session, task or project, waited on you first: a table of how
 * long each waited on you, worked, stayed open, had your attention, what it
 * cost, its restarts and the pull requests it followed, ten rows to a page.
 * The figures that matter less give way first on a narrow page. A session row
 * opens the session. A session in two tasks counts in both, so task rows are
 * not a split of the whole.
 */
export function SessionsBreakdown({ data, locale }: { data: SessionAnalytics; locale: string }) {
  const { t } = useTranslation();
  const { group, setGroup } = useSessionsGroup();
  const { page, setPage } = useAnalyticsPage();
  // A refetch that fails is not drawn here: the names it last read stay, and a
  // project it never read reads as not found.
  const names = useSuspenseProjects(
    (projects) => new Map(projects.map((project) => [project.id, project.name])),
  ).data;
  const rows: Row[] = breakdownRows(group, data, {
    project: (id) => names.get(id) ?? t('analytics.sessions.breakdown.unnamedProject'),
    session: (id, name) => (
      <Link to="/sessions/$sessionId" params={{ sessionId: id }} className="hover:underline">
        {name || t('analytics.sessions.breakdown.unnamedSession')}
      </Link>
    ),
  });
  const shown = pageOf(rows, page);
  const time = (seconds: number | null) =>
    seconds === null ? t('analytics.table.none') : formatWorkTime(seconds, locale);
  const count = (value: number) => formatPoints(value, locale, 0);
  const label = t(`analytics.table.${GROUP_LABEL[group]}`);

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
        <FigureTable>
          <FigureTableHead>
            <FigureTableLabel>{label}</FigureTableLabel>
            {group === 'sessions' ? null : (
              <FigureTableCell from="lg">{t('analytics.table.sessions')}</FigureTableCell>
            )}
            <FigureTableCell>{t('analytics.table.waited')}</FigureTableCell>
            <FigureTableCell>{t('analytics.table.working')}</FigureTableCell>
            <FigureTableCell from="xl">{t('analytics.table.open')}</FigureTableCell>
            <FigureTableCell from="2xl">{t('analytics.table.yours')}</FigureTableCell>
            <FigureTableCell from="2xl">{t('analytics.table.cost')}</FigureTableCell>
            <FigureTableCell from="4xl">{t('analytics.table.restarts')}</FigureTableCell>
            <FigureTableCell from="4xl">{t('analytics.table.pulls')}</FigureTableCell>
          </FigureTableHead>
          {shown.rows.map((row) => (
            <FigureTableRow key={row.key}>
              <FigureTableLabel>{row.label}</FigureTableLabel>
              {group === 'sessions' ? null : (
                <FigureTableCell from="lg">{count(row.sessions)}</FigureTableCell>
              )}
              <FigureTableCell>{time(row.blockedSeconds)}</FigureTableCell>
              <FigureTableCell>{time(row.workingSeconds)}</FigureTableCell>
              <FigureTableCell from="xl">
                {formatWorkTime(row.durationSeconds, locale)}
              </FigureTableCell>
              <FigureTableCell from="2xl">
                {formatWorkTime(row.attendedSeconds, locale)}
              </FigureTableCell>
              <FigureTableCell from="2xl">
                {row.costUsd === null ? t('analytics.table.none') : formatUsd(row.costUsd, locale)}
              </FigureTableCell>
              <FigureTableCell from="4xl">{count(row.restarts)}</FigureTableCell>
              <FigureTableCell from="4xl">{count(row.pullsFollowed)}</FigureTableCell>
            </FigureTableRow>
          ))}
          <AnalyticsPager page={shown} onPage={setPage} />
        </FigureTable>
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.sessions.breakdown.noTasks')}</p>
      )}
    </Panel>
  );
}
