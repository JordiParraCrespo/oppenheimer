import { FigureTableCell, FigureTableHead, FigureTableLabel } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * The every-tool table's column heads, drawn by the table and by its
 * placeholder alike, so the two cannot drift. The range before and the share
 * that failed give way first on a narrow page.
 */
export function ToolsBreakdownHead() {
  const { t } = useTranslation();
  return (
    <FigureTableHead>
      <FigureTableLabel>{t('analytics.table.tool')}</FigureTableLabel>
      <FigureTableCell>{t('analytics.table.calls')}</FigureTableCell>
      <FigureTableCell from="md">{t('analytics.table.before')}</FigureTableCell>
      <FigureTableCell from="lg">{t('analytics.table.failed')}</FigureTableCell>
    </FigureTableHead>
  );
}
