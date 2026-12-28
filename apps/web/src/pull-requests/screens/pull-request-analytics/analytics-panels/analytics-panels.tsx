import {
  BarList,
  Callout,
  ChartRow,
  KpiGrid,
  KpiTile,
  Panel,
  PanelGrid,
  RingChart,
  StatCard,
} from '@oppenheimer/design-system-web';
import { Bot, User } from '@oppenheimer/design-system-web/icons';
import type {
  PullRequestAnalytics,
  PullRequestAnalyticsRange,
} from '@oppenheimer/frontend-consumer';
import { shareOf } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { HEADLINE_FIGURES as FIGURES, LANE_TONE } from '../lib/analytics-view';
import { AnalyticsCi } from './analytics-ci';
import { AnalyticsDelta } from './analytics-figure';
import { AnalyticsSessionsFollowed } from './analytics-sessions-followed';
import { CreatedMergedPanel } from './created-merged-panel';
import { deltaOf, formatHours } from './lib/view';

/**
 * The period's figures and panels, once there are repositories to count:
 * GitHub's answers first (the headline tiles keep their change against the
 * period before, which this tab has always drawn), then what Oppenheimer keeps about the same
 * repositories (CI diagnoses, the pull requests sessions followed, review
 * sessions).
 */
export function AnalyticsPanels({
  data,
  settled,
}: {
  data: PullRequestAnalytics;
  settled: PullRequestAnalyticsRange;
}) {
  const { t } = useTranslation();
  const vsPrevious = t(`pullRequests.analytics.vsPrevious.${settled}`);
  const mergedTotal = data.lanes.reduce((sum, lane) => sum + lane.value, 0);
  const waitingTotal = data.waiting.reduce((sum, row) => sum + row.value, 0);
  const from = (value: string) => t('pullRequests.analytics.from', { value });

  return (
    <>
      {data.complete ? null : <Callout>{t(`pullRequests.analytics.capped.${settled}`)}</Callout>}
      <CreatedMergedPanel analytics={data} />
      <KpiGrid className="md:grid-cols-3 lg:grid-cols-3">
        <KpiTile
          family={FIGURES.reviewedByYou.family}
          icon={<FIGURES.reviewedByYou.icon />}
          label={t(FIGURES.reviewedByYou.label)}
          value={data.reviewedByYou.value}
          detail={
            <AnalyticsDelta
              delta={deltaOf(data.reviewedByYou, true)}
              previous={from(String(data.reviewedByYou.previous))}
            />
          }
        />
        <KpiTile
          family={FIGURES.waitForReview.family}
          icon={<FIGURES.waitForReview.icon />}
          label={t(FIGURES.waitForReview.label)}
          value={formatHours(data.waitForReview.value)}
          detail={
            <AnalyticsDelta
              delta={deltaOf(data.waitForReview, false)}
              previous={from(formatHours(data.waitForReview.previous))}
            />
          }
        />
        <KpiTile
          family={FIGURES.timeToMerge.family}
          icon={<FIGURES.timeToMerge.icon />}
          label={t(FIGURES.timeToMerge.label)}
          value={formatHours(data.timeToMerge.value)}
          detail={
            <AnalyticsDelta
              delta={deltaOf(data.timeToMerge, false)}
              previous={from(formatHours(data.timeToMerge.previous))}
            />
          }
        />
      </KpiGrid>
      <Panel title={t('pullRequests.analytics.waitTitle')} meta={vsPrevious}>
        <div className="grid gap-2 sm:grid-cols-2">
          <StatCard
            label={
              <span className="flex items-center gap-2">
                <span className="size-2 rounded-pill bg-chart-1" />
                {t('pullRequests.analytics.agents')}
                <Bot className="ml-auto size-3.5 text-fg-subtle" aria-hidden />
              </span>
            }
            value={formatHours(data.waitForReviewAgents.value)}
            detail={
              <AnalyticsDelta
                delta={deltaOf(data.waitForReviewAgents, false)}
                previous={from(formatHours(data.waitForReviewAgents.previous))}
              />
            }
          />
          <StatCard
            label={
              <span className="flex items-center gap-2">
                <span className="size-2 rounded-pill bg-chart-2" />
                {t('pullRequests.analytics.people')}
                <User className="ml-auto size-3.5 text-fg-subtle" aria-hidden />
              </span>
            }
            value={formatHours(data.waitForReviewPeople.value)}
            detail={
              <AnalyticsDelta
                delta={deltaOf(data.waitForReviewPeople, false)}
                previous={from(formatHours(data.waitForReviewPeople.previous))}
              />
            }
          />
        </div>
      </Panel>
      <PanelGrid>
        <Panel title={t('pullRequests.analytics.laneMix')} meta={vsPrevious}>
          <RingChart
            label={t('pullRequests.analytics.mergedWord')}
            value={mergedTotal}
            segments={data.lanes.map((lane) => ({
              key: lane.lane,
              label: t(`pullRequests.lanes.${lane.lane}`),
              value: lane.value,
              tone: LANE_TONE[lane.lane],
            }))}
          />
          <div className="flex flex-col">
            {data.lanes.map((lane) => (
              <ChartRow
                key={lane.lane}
                tone={LANE_TONE[lane.lane]}
                label={t(`pullRequests.lanes.${lane.lane}`)}
                value={lane.value}
                share={`${shareOf(lane.value, mergedTotal)}%`}
                delta={
                  <AnalyticsDelta
                    delta={{
                      value: `${lane.value - lane.previous >= 0 ? '+' : '−'}${Math.abs(lane.value - lane.previous)}`,
                      tone: 'flat',
                    }}
                    previous=""
                  />
                }
              />
            ))}
          </div>
        </Panel>
        <Panel
          title={t('pullRequests.analytics.waited')}
          meta={
            <span className="figures">
              {t('pullRequests.analytics.waitedMeta', { n: waitingTotal })}
            </span>
          }
        >
          {data.waiting.length ? (
            <BarList
              rows={data.waiting.map((row) => ({
                key: row.reason,
                label: t(`pullRequests.blocker.${row.reason}`),
                value: row.value,
                share: shareOf(row.value, waitingTotal),
                detail: t('pullRequests.analytics.medianHold', {
                  hours: formatHours(row.medianHours),
                }),
              }))}
            />
          ) : (
            <p className="m-0 text-sm text-fg-muted">{t('pullRequests.analytics.nothingWaits')}</p>
          )}
        </Panel>
      </PanelGrid>
      <AnalyticsCi ci={data.ci} />
      <AnalyticsSessionsFollowed data={data} />
    </>
  );
}
