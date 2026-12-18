import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import type { ComponentProps, ReactNode } from 'react';
import { AiPageSkeleton } from '../components/ai-page-skeleton';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { useAnalyticsRange } from '../hooks/use-analytics-view';

/**
 * An AI page read under Suspense: its placeholder in the shape it lands in and
 * a first failure, under the header the tabs share.
 *
 * The boundary is keyed by the range and project: a failure is kept until
 * Retry, and another pick should read that one rather than show the old error.
 */
export function AiPageState({
  skeleton,
  loadFailed,
  children,
}: {
  skeleton: ComponentProps<typeof AiPageSkeleton>;
  loadFailed: string;
  children: ReactNode;
}) {
  const { days } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return (
    <QueryState key={`${days.from}:${days.to}:${projectId ?? 'all'}`}>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <AiPageSkeleton {...skeleton} />
      </QueryState.Pending>
      <QueryState.Error fallback={loadFailed} />
      <QueryState.Data>{children}</QueryState.Data>
    </QueryState>
  );
}
