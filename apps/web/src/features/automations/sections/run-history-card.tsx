import { RunHistory } from '@oppenheimer/design-system-web';
import { useSuspenseRunHistory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useLocale, viewerTimeZone } from '@oppenheimer/frontend-web';
import { RUN_HISTORY_DAYS } from '@oppenheimer/shared/automations';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { monthDay } from '../lib/time';

/** A `YYYY-MM-DD` local day as the axis prints it ("Sep 28"). */
function dayLabel(date: string | undefined, locale: string): string {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  return monthDay(new Date(Date.UTC(year, month - 1, day, 12)), locale, 'UTC');
}

/**
 * Run history: one bar per local day, the viewer's days because the zone
 * travels with the request. The last thirty days, or, beside the runs list,
 * the days the list picked, so the chart and the list cover the same days;
 * a new period keeps the old bars until its own answer. The overview's Automations tab
 * shows a "65 runs ›" link to the Runs tab, while the Runs tab and an
 * automation's page show the legend. It is always drawn, a new workspace's
 * thirty empty days included, so the page keeps its shape from the first
 * visit. It reads under Suspense: the `QueryState` its page puts around it
 * holds the place with a card-sized placeholder and says a first failure; a
 * refetch that fails keeps the bars and says so above them.
 */
export function RunHistoryCard({
  automationId,
  onOpenRuns,
  period,
}: {
  automationId?: string;
  /** The days and the header's name for them; the last thirty days when absent. */
  period?: { from: string; to: string; label: string };
  /** Present: the header links to the runs instead of printing the legend. */
  onOpenRuns?: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  // The days and their name move together, so the header never names a period
  // over the bars of the one before.
  const shown = useDeferredValue(period);
  const from = shown?.from;
  const to = shown?.to;
  const filter =
    from && to
      ? { automationId, from, to, timezone: viewerTimeZone() }
      : { automationId, days: RUN_HISTORY_DAYS, timezone: viewerTimeZone() };
  const { data, error } = useSuspenseRunHistory(filter);

  return (
    <>
      <ErrorAlert error={error} fallback={t('automations.history.loadFailed')} />
      <RunHistory
        title={t('automations.history.title')}
        range={shown?.label ?? t('automations.history.range.d30')}
        succeededLabel={t('automations.history.succeeded')}
        failedLabel={t('automations.history.failed')}
        days={data.days.map((day) => ({ date: day.date, ok: day.succeeded, failed: day.failed }))}
        link={
          onOpenRuns
            ? { label: t('automations.history.runs', { count: data.total }), onClick: onOpenRuns }
            : undefined
        }
        axis={[
          dayLabel(data.days[0]?.date, locale),
          // One day is named once.
          data.days.length > 1 ? dayLabel(data.days.at(-1)?.date, locale) : '',
        ]}
      />
    </>
  );
}
