import {
  ChartHero,
  KpiGrid,
  KpiTileSkeleton,
  Panel,
  PanelGrid,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { Bot, User } from '@oppenheimer/design-system-web/icons';
import type { PullRequestAnalyticsRange } from '@oppenheimer/frontend-consumer';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { HEADLINE_FIGURES } from '../lib/analytics-view';
import { DELTA_PLACEHOLDER, StatCardSkeleton } from './stat-card-skeleton';

/** A per-day chart's bar heights: a shape, not data. */
const BARS = [
  'h-[32%]',
  'h-[38%]',
  'h-[30%]',
  'h-[35%]',
  'h-[30%]',
  'h-[40%]',
  'h-[34%]',
  'h-[36%]',
  'h-[30%]',
  'h-[42%]',
  'h-[50%]',
  'h-[46%]',
  'h-[52%]',
  'h-[50%]',
  'h-[56%]',
  'h-[54%]',
  'h-[60%]',
  'h-[52%]',
  'h-[57%]',
  'h-[50%]',
  'h-[56%]',
  'h-[62%]',
  'h-[55%]',
  'h-[60%]',
  'h-[68%]',
  'h-[80%]',
  'h-[74%]',
  'h-[90%]',
  'h-[70%]',
  'h-[62%]',
];

/**
 * Analytics before the period answers, under the header the screen draws for
 * real: every panel and card in its own frame at its height, its title and
 * labels written, a bar where each figure goes and the charts' shapes in
 * outline, so the numbers land in place and nothing below them moves.
 */
export function AnalyticsSkeleton({ range }: { range: PullRequestAnalyticsRange }) {
  const { t } = useTranslation();
  const vsPrevious = t(`pullRequests.analytics.vsPrevious.${range}`);
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <Panel>
        <div className="flex flex-wrap items-start gap-7">
          {(
            [
              ['chart-1', t('pullRequests.analytics.created')],
              ['chart-2', t('pullRequests.analytics.merged')],
            ] as const
          ).map(([tone, label]) => (
            <ChartHero
              key={tone}
              tone={tone}
              label={label}
              value={<Skeleton shape="sm" className="h-10 w-14" />}
              delta={DELTA_PLACEHOLDER}
            />
          ))}
          <span className="flex-1" />
          <Skeleton shape="pill" className="h-(--control-h-md) w-90" />
        </div>
        <div aria-hidden className="flex h-70.5 flex-col justify-end gap-3 pt-6">
          <div className="flex min-h-0 flex-1 items-end gap-1.5">
            {BARS.map((height, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a bar's place is its identity.
              <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 ${height}`} />
            ))}
          </div>
          <Skeleton shape="sm" className="h-2.5 w-full opacity-60" />
        </div>
        <div aria-hidden className="flex h-4 items-center gap-4">
          <Skeleton shape="sm" className="h-2.5 w-20" />
          <Skeleton shape="sm" className="h-2.5 w-20" />
        </div>
      </Panel>
      <KpiGrid className="md:grid-cols-3 lg:grid-cols-3">
        {Object.values(HEADLINE_FIGURES).map((figure) => (
          <KpiTileSkeleton
            key={figure.label}
            family={figure.family}
            icon={<figure.icon />}
            label={t(figure.label)}
            detail={DELTA_PLACEHOLDER}
          />
        ))}
      </KpiGrid>
      <Panel title={t('pullRequests.analytics.waitTitle')} meta={vsPrevious}>
        <div className="grid gap-2 sm:grid-cols-2">
          <StatCardSkeleton
            label={
              <span className="flex items-center gap-2">
                <span className="size-2 rounded-pill bg-chart-1" />
                {t('pullRequests.analytics.agents')}
                <Bot className="ml-auto size-3.5 text-fg-subtle" aria-hidden />
              </span>
            }
          />
          <StatCardSkeleton
            label={
              <span className="flex items-center gap-2">
                <span className="size-2 rounded-pill bg-chart-2" />
                {t('pullRequests.analytics.people')}
                <User className="ml-auto size-3.5 text-fg-subtle" aria-hidden />
              </span>
            }
          />
        </div>
      </Panel>
      <PanelGrid>
        <Panel title={t('pullRequests.analytics.laneMix')} meta={vsPrevious}>
          {/* A block stands in here: the lane mix's ring chart, one disc at its own size. */}
          <Skeleton aria-hidden shape="pill" className="size-37 self-center" />
          <div aria-hidden className="flex flex-col">
            {['w-16', 'w-20', 'w-14'].map((width) => (
              <div key={width} className="flex h-9.5 items-center gap-3">
                <Skeleton shape="sm" className={`h-2.5 ${width}`} />
                <span className="flex-1" />
                <Skeleton shape="sm" className="h-2.5 w-24" />
              </div>
            ))}
          </div>
        </Panel>
        <Panel
          title={t('pullRequests.analytics.waited')}
          meta={<Skeleton shape="sm" className="h-2.5 w-24" />}
        >
          <div aria-hidden className="flex flex-col gap-3">
            {['w-3/4', 'w-1/2', 'w-2/5', 'w-1/4'].map((width) => (
              <div key={width} className="flex h-13.5 flex-col justify-center gap-2">
                <div className="flex items-center justify-between">
                  <Skeleton shape="sm" className="h-2.5 w-32" />
                  <Skeleton shape="sm" className="h-2.5 w-10" />
                </div>
                <Skeleton shape="pill" className={`h-1.5 ${width}`} />
                <Skeleton shape="sm" className="h-2 w-24 opacity-60" />
              </div>
            ))}
          </div>
        </Panel>
      </PanelGrid>
      <Panel
        title={t('pullRequests.analytics.ci.title')}
        meta={t('pullRequests.analytics.ci.meta')}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <StatCardSkeleton label={t('pullRequests.analytics.ci.diagnosed')} />
          <StatCardSkeleton label={t('pullRequests.analytics.ci.flaky')} />
        </div>
        <div aria-hidden className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-3">
            {['w-3/4', 'w-1/2', 'w-1/4'].map((width) => (
              <div key={width} className="flex flex-col gap-2">
                <Skeleton shape="sm" className="h-2.5 w-24" />
                <Skeleton shape="pill" className={`h-1.5 ${width}`} />
              </div>
            ))}
          </div>
          {/* A block stands in here: the causes' ring chart, one disc at its own size. */}
          <Skeleton shape="pill" className="size-37 self-center" />
        </div>
      </Panel>
      <PanelGrid>
        <Panel
          title={t('pullRequests.analytics.funnel.title')}
          meta={t('pullRequests.analytics.funnel.meta')}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <StatCardSkeleton label={t('pullRequests.analytics.funnel.followed')} />
            <StatCardSkeleton label={t('pullRequests.analytics.funnel.merged')} />
          </div>
        </Panel>
        <Panel
          title={t('pullRequests.analytics.reviews.title')}
          meta={t('pullRequests.analytics.reviews.meta')}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <StatCardSkeleton label={t('pullRequests.analytics.reviews.started')} />
            <StatCardSkeleton label={t('pullRequests.analytics.reviews.median')} />
          </div>
        </Panel>
      </PanelGrid>
    </div>
  );
}
