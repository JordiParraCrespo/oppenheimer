import {
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRowSkeleton,
  Panel,
  PanelGrid,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsTilesSkeleton } from '../../components/analytics-tiles-skeleton';
import { SESSION_FIGURES } from '../../lib/kpi-figures';

/** The table's figure columns by session, each from the width it shows at. */
const FIGURES = [undefined, undefined, 'xl', '2xl', '2xl', '4xl', '4xl'] as const;

const BARS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

/**
 * The Sessions tab before it answers, in the order it lands: the tiles with
 * their labels, the agent time and waiting panels, the starts, where they
 * run and the table, each under its title, so no heading moves.
 */
export function SessionsSkeleton() {
  const { t } = useTranslation();
  const chart = (
    <div aria-hidden className="flex h-55 items-end gap-3 pl-10.5">
      {BARS.map((height, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a bar's place is its identity.
        <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 ${height}`} />
      ))}
    </div>
  );
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <AnalyticsTilesSkeleton figures={SESSION_FIGURES} />
      <PanelGrid>
        <Panel title={t('analytics.sessions.time.title')}>{chart}</Panel>
        <Panel title={t('analytics.sessions.waiting.title')}>{chart}</Panel>
      </PanelGrid>
      <Panel title={t('analytics.sessions.starts.title')}>{chart}</Panel>
      <Panel title={t('analytics.sessions.places.title')}>
        {/* A block stands in here: the places and hosts are one shape until they land. */}
        <Skeleton shape="sm" className="h-28 w-full" />
      </Panel>
      <Panel title={t('analytics.sessions.breakdown.sessions')}>
        <FigureTable>
          <FigureTableHead>
            <FigureTableLabel>{t('analytics.table.session')}</FigureTableLabel>
            <FigureTableCell>{t('analytics.table.waited')}</FigureTableCell>
            <FigureTableCell>{t('analytics.table.working')}</FigureTableCell>
            <FigureTableCell from="xl">{t('analytics.table.open')}</FigureTableCell>
            <FigureTableCell from="2xl">{t('analytics.table.yours')}</FigureTableCell>
            <FigureTableCell from="2xl">{t('analytics.table.cost')}</FigureTableCell>
            <FigureTableCell from="4xl">{t('analytics.table.restarts')}</FigureTableCell>
            <FigureTableCell from="4xl">{t('analytics.table.pulls')}</FigureTableCell>
          </FigureTableHead>
          {[0, 1, 2, 3].map((index) => (
            <FigureTableRowSkeleton key={index} index={index} figures={FIGURES} />
          ))}
        </FigureTable>
      </Panel>
    </div>
  );
}
