import { BarList, ChartRow, Panel, RingChart, StatCard } from '@oppenheimer/design-system-web';
import type { PullRequestAnalyticsCi } from '@oppenheimer/frontend-consumer';
import { useLocale } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { percentOf, RELATION_TONE, shareOf } from '../lib/analytics-view';
import { pullRequestLink } from '../lib/pull-request-search';

/**
 * The failing checks someone looked into: how many, the share found flaky,
 * which checks fail most, what caused them, and the newest diagnoses, each
 * opening its pull request. A diagnosis is a record a person or a bot made,
 * so a quiet period here means nobody looked, which the empty state says.
 */
export function AnalyticsCi({ ci }: { ci: PullRequestAnalyticsCi }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const flaky = percentOf(ci.flakyShare);
  const hidden = ci.checkCount - ci.checks.length;
  const date = (at: string) =>
    new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric' });

  return (
    <Panel title={t('pullRequests.analytics.ci.title')} meta={t('pullRequests.analytics.ci.meta')}>
      <div className="grid gap-2 sm:grid-cols-2">
        <StatCard
          label={t('pullRequests.analytics.ci.diagnosed')}
          value={ci.diagnosed}
          detail={
            <span className="text-xs text-fg-muted">
              {ci.diagnosed
                ? t('pullRequests.analytics.ci.checks', { count: ci.checkCount })
                : t('pullRequests.analytics.ci.noneDiagnosed')}
            </span>
          }
        />
        <StatCard
          label={t('pullRequests.analytics.ci.flaky')}
          value={flaky ?? t('pullRequests.analytics.none')}
          detail={
            <span className="text-xs text-fg-muted">
              {flaky === null
                ? t('pullRequests.analytics.ci.flakyUnmeasured')
                : t('pullRequests.analytics.ci.flakyOf', {
                    flaky: ci.flaky,
                    diagnosed: ci.diagnosed,
                  })}
            </span>
          }
        />
      </div>
      {ci.diagnosed === 0 ? (
        <p className="m-0 text-sm text-fg-muted">{t('pullRequests.analytics.ci.empty')}</p>
      ) : (
        <>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex flex-col gap-3">
              <h3 className="m-0 text-sm font-medium text-fg">
                {t('pullRequests.analytics.ci.byCheck')}
              </h3>
              <BarList
                rows={ci.checks.map((check) => ({
                  key: check.check,
                  label: check.check,
                  value: check.diagnosed,
                  share: shareOf(check.diagnosed, ci.diagnosed),
                  detail: check.flaky
                    ? t('pullRequests.analytics.ci.checkFlaky', { count: check.flaky })
                    : undefined,
                }))}
              />
              {hidden > 0 ? (
                <p className="m-0 text-xs text-fg-muted">
                  {t('pullRequests.analytics.ci.moreChecks', { count: hidden })}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-3">
              <h3 className="m-0 text-sm font-medium text-fg">
                {t('pullRequests.analytics.ci.relations')}
              </h3>
              <RingChart
                label={t('pullRequests.analytics.ci.relationsWord')}
                value={ci.diagnosed}
                segments={ci.relations.map((row) => ({
                  key: row.relation,
                  label: t(`pullRequests.analytics.ci.relation.${row.relation}`),
                  value: row.value,
                  tone: RELATION_TONE[row.relation],
                }))}
              />
              <div className="flex flex-col">
                {ci.relations.map((row) => (
                  <ChartRow
                    key={row.relation}
                    tone={RELATION_TONE[row.relation]}
                    label={t(`pullRequests.analytics.ci.relation.${row.relation}`)}
                    value={row.value}
                    share={`${shareOf(row.value, ci.diagnosed)}%`}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <h3 className="m-0 mb-1 text-sm font-medium text-fg">
              {t('pullRequests.analytics.ci.latest')}
            </h3>
            <ul className="m-0 flex list-none flex-col p-0">
              {ci.latest.map((finding) => (
                <li
                  key={`${finding.githubRepoId}:${finding.number}:${finding.check}:${finding.createdAt}`}
                  className="flex flex-col gap-0.5 border-t border-border-subtle py-2.5 text-[13.5px]"
                >
                  <span className="flex min-w-0 items-baseline gap-2">
                    <Link
                      {...pullRequestLink(finding, 'description')}
                      className="min-w-0 truncate text-fg hover:underline"
                    >
                      {finding.repository} #{finding.number}
                    </Link>
                    <span className="truncate text-fg-muted">{finding.check}</span>
                    <span className="flex-1" />
                    <span className="shrink-0 text-xs text-fg-muted">
                      {t(`pullRequests.analytics.ci.flake.${finding.flake}`)} ·{' '}
                      {date(finding.createdAt)}
                    </span>
                  </span>
                  <span className="line-clamp-2 text-fg-muted">{finding.rootCause}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </Panel>
  );
}
