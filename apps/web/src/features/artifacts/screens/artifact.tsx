import { EmptyState, Skeleton } from '@oppenheimer/design-system-web';
import { Compass } from '@oppenheimer/design-system-web/icons';
import { AppError } from '@oppenheimer/frontend-core';
import { PageBar, QueryState, RouteError } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ArtifactPage } from '../sections/artifact-page';

/**
 * An artifact's page. The page reads the artifact under Suspense; the screen
 * draws the rungs around it — loading, failed, gone — and `ArtifactPage`
 * draws it once it is there.
 */
export function ArtifactScreen({ artifactId }: { artifactId: string }) {
  const { t } = useTranslation();
  return (
    <QueryState>
      <QueryState.Pending>
        <div className="flex h-full min-h-0 flex-col">
          <PageBar title="" />
          <div className="flex min-h-0 flex-1 px-4 pb-3">
            {/* A block stands in here: the page is the bot's own, its shape unknown until it runs. */}
            <Skeleton className="flex-1 rounded-xl" />
          </div>
        </div>
      </QueryState.Pending>
      {/* Only a 404 is "gone"; any other failure says so and tries again through the boundary. */}
      <QueryState.Error>
        {(error, retry) =>
          error instanceof AppError && error.status === 404 ? (
            <div className="flex h-full min-h-0 flex-col">
              <PageBar title={t('artifacts.page.back')} />
              <EmptyState>
                <EmptyState.Header>
                  <EmptyState.Media variant="icon">
                    <Compass />
                  </EmptyState.Media>
                  <EmptyState.Title>{t('artifacts.page.notFoundTitle')}</EmptyState.Title>
                  <EmptyState.Description>{t('artifacts.page.notFound')}</EmptyState.Description>
                </EmptyState.Header>
              </EmptyState>
            </div>
          ) : (
            <RouteError error={error} onRetry={retry} />
          )
        }
      </QueryState.Error>
      <QueryState.Data>
        <ArtifactPage artifactId={artifactId} />
      </QueryState.Data>
    </QueryState>
  );
}
