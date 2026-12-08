import { Button, EmptyState, PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { FolderX } from '@oppenheimer/design-system-web/icons';
import { AppError } from '@oppenheimer/frontend-core';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsSkeleton } from '../components/analytics-skeleton';
import { useAnalyticsRange } from '../hooks/use-analytics-range';
import { AnalyticsOverview } from '../sections/analytics-overview';

/** `GET /pulls/analytics`'s answer to a project the caller cannot see. */
const PROJECT_NOT_FOUND = 'PROJECTS_001';

/**
 * Analytics' GitHub tab. The overview reads the period
 * under Suspense; this draws its placeholder — the real header and range,
 * the panels in outline — and a first failure.
 *
 * Keyed by the project, so a project dropped from the address (the picker
 * found it gone) reads again rather than keeping the failure its read met. A
 * project the read cannot find says so, with the way back to every project.
 */
export function PullRequestAnalyticsScreen({ projectMeta }: { projectMeta?: ReactNode }) {
  const { t } = useTranslation();
  const { range, projectId, showAllProjects } = useAnalyticsRange();
  return (
    <QueryState key={projectId ?? 'all'}>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-80" />
        </PageHeaderMeta>
        <AnalyticsSkeleton range={range} />
      </QueryState.Pending>
      <QueryState.Error>
        {(error, retry) =>
          // Only the project's own refusal: GitHub's 404s are failures, not a missing project.
          error instanceof AppError && error.code === PROJECT_NOT_FOUND ? (
            <EmptyState>
              <EmptyState.Header>
                <EmptyState.Media variant="icon">
                  <FolderX />
                </EmptyState.Media>
                <EmptyState.Title>{t('analytics.project.notFoundTitle')}</EmptyState.Title>
                <EmptyState.Description>
                  {t('analytics.project.notFoundDescription')}
                </EmptyState.Description>
              </EmptyState.Header>
              <EmptyState.Content>
                <Button variant="secondary" onClick={showAllProjects}>
                  {t('analytics.project.showAll')}
                </Button>
              </EmptyState.Content>
            </EmptyState>
          ) : (
            <ErrorAlert
              error={error}
              fallback={t('pullRequests.analytics.loadFailed')}
              action={
                <Button variant="ghost" size="sm" onClick={retry}>
                  {t('common.retry')}
                </Button>
              }
            />
          )
        }
      </QueryState.Error>
      <QueryState.Data>
        <AnalyticsOverview projectMeta={projectMeta} />
      </QueryState.Data>
    </QueryState>
  );
}
