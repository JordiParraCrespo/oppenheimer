import {
  AreaChart,
  ChartLegend,
  type ChartSeries,
  Panel,
  StatCard,
  Link as TextLink,
} from '@oppenheimer/design-system-web';
import { useSuspensePlanStats } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  formatCalendarDay,
  formatTokens,
  formatUsd,
  niceTicks,
  peakOf,
  StatChange,
  useLocale,
  weeklyPoints,
} from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { ProjectUsagePanels } from '../components/project-usage-panels';
import { useStatsQuery } from '../hooks/use-stats-query';

/**
 * A project's Stats: tasks completed and created, and tokens and agent cost
 * once any session reports them (nothing is drawn for them before), each
 * against the period of the same length before. Pull requests are not in
 * the API's stats yet, so they are not drawn. The tasks chart links to
 * Analytics' Work tab for the project, which holds the rest.
 *
 * Read under Suspense, in the screen's `QueryState`, with the range deferred:
 * a new range renders in the background and the one on screen stays until it
 * answers. A refetch that fails keeps the numbers and says so above them.
 */
export function ProjectStatsSection({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const query = useDeferredValue(useStatsQuery(projectId));
  const { data, error } = useSuspensePlanStats(query);
  const { current, previous } = data;
  const weekLabels = data.weeks.map((week) => formatCalendarDay(week, locale));
  const measured = data.tokensMeasured !== 'none' && (current.tokensByModel?.length ?? 0) > 0;
  const headless = t('projects.stats.headlessOnly');
  const compare = {
    vsPrevious: t('projects.stats.vsPrevious'),
    noPrevious: t('projects.stats.noPrevious'),
  };
  const taskSeries: ChartSeries[] = [
    { key: 'completed', label: t('projects.stats.completed'), tone: 'chart-1' },
    { key: 'created', label: t('projects.stats.created'), tone: 'chart-2' },
  ];
  const tasks = { completed: current.completedByWeek, created: current.createdByWeek };

  return (
    <>
      <ErrorAlert error={error} fallback={t('projects.stats.loadFailed')} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3">
        <StatCard
          label={t('projects.stats.tasksCompleted')}
          value={current.tasksCompleted}
          detail={
            <StatChange
              {...compare}
              now={current.tasksCompleted}
              before={previous?.tasksCompleted}
              higherIsBetter
            />
          }
        />
        <StatCard
          label={t('projects.stats.tasksCreated')}
          value={current.tasksCreated}
          detail={
            <StatChange
              {...compare}
              now={current.tasksCreated}
              before={previous?.tasksCreated}
              higherIsBetter={null}
            />
          }
        />
        {measured && current.tokens !== null ? (
          <StatCard
            label={t('projects.stats.tokens')}
            value={formatTokens(current.tokens, locale)}
            unit={headless}
            detail={
              <StatChange
                {...compare}
                now={current.tokens}
                before={previous?.tokens}
                higherIsBetter={null}
              />
            }
          />
        ) : null}
        {measured && current.costUsd !== null ? (
          <StatCard
            label={t('projects.stats.cost')}
            value={formatUsd(current.costUsd, locale)}
            unit={headless}
            detail={
              <StatChange
                {...compare}
                now={current.costUsd}
                before={previous?.costUsd}
                higherIsBetter={false}
              />
            }
          />
        ) : null}
      </div>
      <Panel
        title={t('projects.stats.tasksTitle')}
        meta={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <ChartLegend series={taskSeries} />
            <span className="text-sm">
              <TextLink render={<Link to="/analytics/work" search={{ project: projectId }} />}>
                {t('projects.stats.openWork')}
              </TextLink>
            </span>
          </span>
        }
      >
        <AreaChart
          series={taskSeries}
          points={weeklyPoints(weekLabels, tasks)}
          ticks={niceTicks(peakOf(tasks))}
          aria-label={t('projects.stats.tasksTitle')}
        />
      </Panel>
      {measured ? (
        <ProjectUsagePanels current={current} weekLabels={weekLabels} locale={locale} />
      ) : null}
    </>
  );
}
