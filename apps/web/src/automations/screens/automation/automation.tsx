import { EditorPageBack, EmptyState } from '@oppenheimer/design-system-web';
import { Compass } from '@oppenheimer/design-system-web/icons';
import { AppError } from '@oppenheimer/frontend-core';
import { QueryState, RouteError } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { RunHistorySkeleton } from '../../run-history-card/run-history-card-skeleton';
import {
  useRunHistoryRange,
  useRunPeriodLabel,
} from '../../tables/runs-table/hooks/use-run-period-label';
import { useRunsFilters } from '../../tables/runs-table/hooks/use-runs-filters';
import { DEFAULT_RUN_RANGE } from '../../tables/runs-table/lib/runs-search';
import { RunsSkeleton } from '../../tables/runs-table/runs-table-skeleton';
import { AutomationDetail } from './automation-detail';
import { AutomationHeaderSkeleton } from './automation-header-skeleton';

/**
 * An automation's page. The page reads the automation under Suspense; the
 * screen draws the rungs around it — loading, failed, gone — and
 * `AutomationDetail` draws it once it is there. While it loads, the page's
 * own parts stand in: Back, the header's shape and the same run-history and
 * runs placeholders the page's nested boundaries draw, so those swap like for
 * like when the automation lands.
 */
export function AutomationScreen({ automationId }: { automationId: string }) {
  const { t } = useTranslation();
  const { state } = useRunsFilters({ automationId });
  const period = useRunPeriodLabel(state);
  const historyRange = useRunHistoryRange(state);

  return (
    <QueryState>
      <QueryState.Pending>
        <div className="flex flex-col gap-4">
          <EditorPageBack render={<Link to="/automations" />}>
            {t('automations.detail.back')}
          </EditorPageBack>
          <AutomationHeaderSkeleton />
          <RunHistorySkeleton range={historyRange} />
          <RunsSkeleton
            status={state.status}
            period={period}
            dirty={state.range !== DEFAULT_RUN_RANGE}
          />
        </div>
      </QueryState.Pending>
      {/* Only a 404 is "not found"; any other failure is a failure, says so, and
          tries again through the boundary. */}
      <QueryState.Error>
        {(error, retry) =>
          error instanceof AppError && error.status === 404 ? (
            <EmptyState>
              <EmptyState.Header>
                <EmptyState.Media variant="icon">
                  <Compass />
                </EmptyState.Media>
                <EmptyState.Description>{t('automations.detail.notFound')}</EmptyState.Description>
              </EmptyState.Header>
            </EmptyState>
          ) : (
            <RouteError error={error} onRetry={retry} />
          )
        }
      </QueryState.Error>
      <QueryState.Data>
        <AutomationDetail automationId={automationId} />
      </QueryState.Data>
    </QueryState>
  );
}
