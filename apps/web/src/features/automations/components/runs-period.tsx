import { DateRangePicker } from '@oppenheimer/design-system-web';
import { useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { useRunsFilters } from '../hooks/use-runs-filters';
import { DEFAULT_RUN_RANGE, RUN_RANGES, runDaysOf } from '../lib/runs-search';

/**
 * The runs list's period, the same picker Analytics has, as the filter row's
 * token: the named periods are its presets and its calendar picks any days.
 * A pick that covers a named period's days keeps its name in the URL, so it
 * moves on at midnight.
 */
export function RunsPeriod({ filters }: { filters: ReturnType<typeof useRunsFilters> }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { today, state } = filters;
  const presets = RUN_RANGES.map((id) => ({
    id,
    label: t(`automations.runs.period.${id}`),
    range: runDaysOf(id, today),
  }));
  return (
    <DateRangePicker
      size="sm"
      compact
      dirty={state.range !== DEFAULT_RUN_RANGE}
      value={state.days}
      onValueChange={(next) => {
        const named = presets.find((p) => p.range.from === next.from && p.range.to === next.to);
        if (named) filters.setRange(named.id);
        else filters.setDays(next);
      }}
      presets={presets}
      today={today}
      locale={locale}
      labels={{
        done: t('automations.runs.period.done'),
        previous: t('automations.runs.period.previousMonth'),
        next: t('automations.runs.period.nextMonth'),
        choose: t('automations.runs.period.label'),
        days: (count) => t('automations.runs.period.days', { count }),
      }}
    />
  );
}
