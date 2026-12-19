import {
  BarChart,
  type BarDatum,
  ChartLegend,
  type ChartSeries,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { WorkAnalytics } from '@oppenheimer/frontend-consumer';
import { calendarAxis, formatCalendarDay } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { measuredTodo } from '../lib/work-analytics';

/**
 * The open milestones' panel beside the To do list, planned against done
 * each day, drawn only from the day TODO days were first logged.
 */
export function WorkPlanPanels({
  data,
  locale,
  milestones,
}: {
  data: WorkAnalytics;
  locale: string;
  /** The open milestones' panel, a read of its own. */
  milestones: ReactNode;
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

  return (
    <PanelGrid>
      {milestones}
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
