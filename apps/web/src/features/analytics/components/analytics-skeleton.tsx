import { ChartHero, Panel, PanelGrid, Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** A rising and falling line's points, as heights: a shape, not data. */
const POINTS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

const FIGURES = [
  'analytics.cards.attended',
  'analytics.cards.tokens',
  'analytics.cards.cost',
  'analytics.cards.sevenDay',
] as const;

/**
 * Analytics before the range answers: the headline's figures with their
 * labels and the two charts' panels with their titles, so nothing above the
 * fold moves when it lands.
 */
export function AnalyticsSkeleton() {
  const { t } = useTranslation();
  const chart = (
    <div aria-hidden className="flex h-55 items-end gap-3 pl-10.5">
      {POINTS.map((height, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a point's place is its identity.
        <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 opacity-60 ${height}`} />
      ))}
    </div>
  );
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <Panel>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-x-8 gap-y-7">
          {FIGURES.map((key) => (
            <ChartHero
              key={key}
              label={t(key)}
              value={<Skeleton shape="sm" className="my-1 inline-block h-8 w-28" />}
              delta={<Skeleton shape="sm" className="h-2.5 w-24" />}
            />
          ))}
        </div>
      </Panel>
      <PanelGrid>
        <Panel title={t('analytics.time.title')}>{chart}</Panel>
        <Panel title={t('analytics.tokens.title')}>{chart}</Panel>
      </PanelGrid>
    </div>
  );
}
