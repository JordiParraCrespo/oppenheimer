import { Panel, PanelGrid, Skeleton, StatCard } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** A rising and falling line's points, as heights: a shape, not data. */
const POINTS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

const CARDS = [
  'analytics.cards.attended',
  'analytics.cards.open',
  'analytics.cards.cost',
  'analytics.cards.sevenDay',
  'analytics.cards.fiveHour',
  'analytics.cards.tools',
] as const;

/**
 * Analytics before the range answers: the cards with their labels and the two
 * charts' panels with their titles, so nothing above the fold moves when it
 * lands.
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
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3">
        {CARDS.map((key) => (
          <StatCard
            key={key}
            label={t(key)}
            value={<Skeleton shape="sm" className="my-1 h-5 w-14" />}
            detail={
              <span className="flex h-4.25 items-center">
                <Skeleton shape="sm" className="h-2.5 w-20" />
              </span>
            }
          />
        ))}
      </div>
      <PanelGrid>
        <Panel title={t('analytics.time.title')}>{chart}</Panel>
        <Panel title={t('analytics.tokens.title')}>{chart}</Panel>
      </PanelGrid>
    </div>
  );
}
