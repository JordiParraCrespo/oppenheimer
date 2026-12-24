import { Panel, PanelGrid, Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsTilesSkeleton } from '../../components/analytics-tiles-skeleton';
import { BOT_FIGURES } from '../../lib/kpi-figures';

/** The table's rows, each a name of its own length. */
const ROWS = ['w-48', 'w-36', 'w-56', 'w-40'];

const BARS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

/**
 * The Bots tab before it answers, in the order it lands: the tiles with their
 * labels, why bots woke and how turns end, waiting on you, the automations
 * and the table by bot, each under its title, so no heading moves.
 */
export function BotsSkeleton() {
  const { t } = useTranslation();
  const chart = (
    <div aria-hidden className="flex h-55 items-end gap-3 pl-10.5">
      {BARS.map((height, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a bar's place is its identity.
        <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 ${height}`} />
      ))}
    </div>
  );
  const rows = ROWS.map((width) => (
    <div key={width} className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <Skeleton shape="sm" className={`h-3 ${width}`} />
        <Skeleton shape="sm" className="h-3 w-12" />
      </div>
      <Skeleton shape="sm" className="h-1.5 w-full" />
      <Skeleton shape="sm" className="h-2.5 w-72" />
    </div>
  ));
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <AnalyticsTilesSkeleton figures={BOT_FIGURES} />
      <PanelGrid>
        <Panel title={t('analytics.bots.woke.title')}>{chart}</Panel>
        <Panel title={t('analytics.bots.endings.title')}>{rows}</Panel>
      </PanelGrid>
      <Panel title={t('analytics.bots.waiting.title')}>{rows}</Panel>
      <Panel title={t('analytics.bots.runs.title')}>{chart}</Panel>
      <Panel title={t('analytics.bots.breakdown.title')}>{rows}</Panel>
    </div>
  );
}
