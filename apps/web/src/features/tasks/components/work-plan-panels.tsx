import {
  BarChart,
  type BarDatum,
  BarList,
  ChartLegend,
  type ChartSeries,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { WorkAnalytics, WorkMilestone } from '@oppenheimer/frontend-consumer';
import { formatCalendarDay } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { calendarAxis, measuredTodo, shareOf } from '../lib/work-analytics';

/**
 * The open milestones, late ones first, each done against total with the
 * day it finishes at the last four weeks' pace against its target; and the
 * To do list, planned against done each day, drawn only from the day TODO
 * days were first logged.
 */
export function WorkPlanPanels({
  data,
  locale,
  milestoneLink,
}: {
  data: WorkAnalytics;
  locale: string;
  /** Plan filtered to the milestone, around its label. */
  milestoneLink: (milestone: WorkMilestone, label: ReactNode) => ReactNode;
}) {
  const { t } = useTranslation();
  const day = (iso: string) => formatCalendarDay(iso, locale);
  const todo = measuredTodo(data);
  const todoSeries: ChartSeries[] = [
    { key: 'planned', label: t('analytics.work.todo.planned'), tone: 'chart-2' },
    { key: 'done', label: t('analytics.work.todo.done'), tone: 'chart-1' },
  ];
  const todoAxis = calendarAxis(
    todo.map((row) => row.day),
    locale,
  );
  const todoData: BarDatum[] = todo.map((row, i) => ({
    key: row.day,
    ...todoAxis[i],
    readoutLabel: day(row.day),
    values: { planned: row.planned ?? 0, done: row.done ?? 0 },
  }));

  const outlook = (milestone: WorkMilestone) => {
    const target = milestone.targetDate
      ? t('analytics.work.milestones.target', { date: day(milestone.targetDate) })
      : t('analytics.work.milestones.noTarget');
    const projected = milestone.projectedDate
      ? t('analytics.work.milestones.projected', { date: day(milestone.projectedDate) })
      : t('analytics.work.milestones.noPace');
    const late = milestone.late ? `${t('analytics.work.milestones.late')} · ` : '';
    return `${late}${projected} · ${target}`;
  };

  return (
    <PanelGrid>
      <Panel
        title={t('analytics.work.milestones.title')}
        meta={t('analytics.work.milestones.meta')}
      >
        {data.milestones.length ? (
          <BarList
            rows={data.milestones.map((milestone) => ({
              key: milestone.milestoneId,
              label: milestoneLink(milestone, milestone.name),
              value: t('analytics.work.milestones.progress', {
                done: milestone.done,
                total: milestone.total,
              }),
              share: shareOf(milestone.done, milestone.total),
              detail: outlook(milestone),
            }))}
          />
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.work.milestones.none')}</p>
        )}
        {data.milestonesTruncated ? (
          <p className="m-0 text-xs text-fg-muted">
            {t('analytics.work.milestones.truncated', { count: data.milestones.length })}
          </p>
        ) : null}
      </Panel>
      <Panel
        title={t('analytics.work.todo.title')}
        meta={
          data.todoMeasuredFrom && todo.length
            ? t('analytics.work.todo.measuredFrom', { date: day(data.todoMeasuredFrom) })
            : undefined
        }
      >
        {todo.length ? (
          <>
            <ChartLegend series={todoSeries} />
            <BarChart
              series={todoSeries}
              data={todoData}
              aria-label={t('analytics.work.todo.title')}
            />
          </>
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.work.todo.notMeasured')}</p>
        )}
      </Panel>
    </PanelGrid>
  );
}
