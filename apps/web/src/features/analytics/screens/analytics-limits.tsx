import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AiPageSkeleton } from '../components/ai-page-skeleton';
import { AiLimits } from '../sections/ai-limits';

/**
 * AI's Limits page: the plan's windows read under Suspense; this draws its
 * placeholder and a first failure, under the header the tabs share.
 */
export function AnalyticsLimitsScreen() {
  const { t } = useTranslation();
  return (
    <QueryState>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <AiPageSkeleton
          tiles={[
            t('analytics.ai.limits.weekUsed'),
            t('analytics.ai.limits.pace'),
            t('analytics.ai.limits.runsOut'),
            t('analytics.ai.limits.windowsFull'),
          ]}
          charts={[t('analytics.ai.limits.weeklyTitle'), t('analytics.ai.limits.fiveHourTitle')]}
          table={null}
        />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.ai.limits.loadFailed')} />
      <QueryState.Data>
        <AiLimits />
      </QueryState.Data>
    </QueryState>
  );
}
