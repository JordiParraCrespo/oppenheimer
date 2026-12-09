import {
  KpiGrid,
  KpiTileSkeleton,
  Panel,
  PanelGrid,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { WORK_FIGURES } from '../lib/work-figures';

/** A day chart's bar heights: a shape, not data. */
const BARS = ['h-[30%]', 'h-[45%]', 'h-[35%]', 'h-[60%]', 'h-[40%]', 'h-[70%]', 'h-[50%]'];

/**
 * The Work tab before the range answers, in the order it lands: the tiles
 * with their labels, the throughput and waits panels, the milestones and To
 * do panels and the table, each titled, so no heading moves when it lands.
 */
export function WorkAnalyticsSkeleton() {
  const { t } = useTranslation();
  const bars = (
    <div aria-hidden className="flex h-55 items-end gap-3">
      {BARS.map((height, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a bar's place is its identity.
        <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 ${height}`} />
      ))}
    </div>
  );
  const rows = (
    <div aria-hidden className="flex flex-col gap-3">
      {['w-3/4', 'w-1/2', 'w-2/5'].map((width) => (
        <div key={width} className="flex h-13.5 flex-col justify-center gap-2">
          <div className="flex items-center justify-between">
            <Skeleton shape="sm" className="h-2.5 w-32" />
            <Skeleton shape="sm" className="h-2.5 w-10" />
          </div>
          <Skeleton shape="pill" className={`h-1.5 ${width}`} />
          <Skeleton shape="sm" className="h-2 w-48" />
        </div>
      ))}
    </div>
  );
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <KpiGrid>
        {Object.values(WORK_FIGURES).map((figure) => (
          <KpiTileSkeleton
            key={figure.label}
            family={figure.family}
            icon={<figure.icon />}
            label={t(figure.label)}
            sparkline={figure.sparkline}
            detail={<Skeleton shape="sm" className="inline-block h-2 w-24 align-middle" />}
          />
        ))}
      </KpiGrid>
      <PanelGrid>
        <Panel title={t('analytics.work.throughput.title')}>{bars}</Panel>
        <Panel title={t('analytics.work.stages.title')}>{bars}</Panel>
      </PanelGrid>
      <PanelGrid>
        <Panel title={t('analytics.work.milestones.title')}>{rows}</Panel>
        <Panel title={t('analytics.work.todo.title')}>{bars}</Panel>
      </PanelGrid>
      <Panel title={t('analytics.work.table.projects')}>{rows}</Panel>
    </div>
  );
}
