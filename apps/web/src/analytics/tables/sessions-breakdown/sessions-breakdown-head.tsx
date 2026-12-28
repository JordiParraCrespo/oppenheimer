import { FigureTableCell, FigureTableHead, FigureTableLabel } from '@oppenheimer/design-system-web';
import type { AnalyticsBreakdownGroup } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/** The table's first column, named for what a row is. */
const GROUP_LABEL = { sessions: 'session', tasks: 'task', projects: 'project' } as const;

/**
 * The Sessions tab's column heads for a grouping, drawn by the table and by
 * its placeholder alike, so the two cannot drift. The figures that matter
 * less give way first on a narrow page.
 */
export function SessionsBreakdownHead({ group }: { group: AnalyticsBreakdownGroup }) {
  const { t } = useTranslation();
  return (
    <FigureTableHead>
      <FigureTableLabel>{t(`analytics.table.${GROUP_LABEL[group]}`)}</FigureTableLabel>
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
  );
}
