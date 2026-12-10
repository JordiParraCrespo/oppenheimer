import {
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRowSkeleton,
  Panel,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

const FIGURES = [undefined, 'md', 'lg'] as const;
const ROWS = [0, 1, 2, 3];

/** The every-tool table before it answers: its head written, a row placeholder per usual row. */
export function ToolsTableSkeleton() {
  const { t } = useTranslation();
  return (
    <Panel title={t('analytics.ai.tools.tableTitle')}>
      <FigureTable>
        <FigureTableHead>
          <FigureTableLabel>{t('analytics.table.tool')}</FigureTableLabel>
          <FigureTableCell>{t('analytics.table.calls')}</FigureTableCell>
          <FigureTableCell from="md">{t('analytics.table.before')}</FigureTableCell>
          <FigureTableCell from="lg">{t('analytics.table.failed')}</FigureTableCell>
        </FigureTableHead>
        {ROWS.map((index) => (
          <FigureTableRowSkeleton key={index} index={index} figures={FIGURES} />
        ))}
      </FigureTable>
    </Panel>
  );
}
