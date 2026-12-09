import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotsSkeleton } from '../components/bots-skeleton';
import { BotsOverview } from '../sections/bots-overview';

/**
 * Analytics' Bots tab: the overview reads the range under Suspense; this
 * draws its placeholder (the range's line, the tiles and panels in outline)
 * and a first failure, under the header the tabs share.
 */
export function AnalyticsBotsScreen() {
  const { t } = useTranslation();
  return (
    <QueryState>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <BotsSkeleton />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.bots.loadFailed')} />
      <QueryState.Data>
        <BotsOverview />
      </QueryState.Data>
    </QueryState>
  );
}
