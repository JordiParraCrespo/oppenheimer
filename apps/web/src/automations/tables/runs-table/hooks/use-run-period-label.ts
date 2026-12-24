import { formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { RunRange } from '../lib/runs-search';

/** The period as the runs list's token names it: a named period, or the picked days. */
export function useRunPeriodLabel(state: { range?: RunRange; days: { from: string; to: string } }) {
  const { t } = useTranslation();
  const locale = useLocale();
  if (state.range) return t(`automations.runs.period.${state.range}`);
  const { from, to } = state.days;
  return `${formatCalendarDay(from, locale)} – ${formatCalendarDay(to, locale)}`;
}

/** The period as the run-history card's header names it: "Last 7 days", or the picked days. */
export function useRunHistoryRange(state: {
  range?: RunRange;
  days: { from: string; to: string };
}) {
  const { t } = useTranslation();
  const picked = useRunPeriodLabel(state);
  return state.range ? t(`automations.history.range.${state.range}`) : picked;
}
