import { EmptyState, Skeleton } from '@oppenheimer/design-system-web';
import { AppError } from '@oppenheimer/frontend-core';
import { QueryState, RouteError } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { SharedArtifactFrame } from '../components/shared-artifact-frame';
import { SharedArtifactPage } from '../sections/shared-artifact-page';

/**
 * A shared artifact, as anyone with its link opens it, signed in or not. A
 * link that opens nothing (never shared, stopped, the page deleted) says so
 * and no more; any other failure says so and tries again.
 */
export function SharedArtifactScreen({ slug }: { slug: string }) {
  const { t } = useTranslation();
  return (
    <QueryState>
      <QueryState.Pending>
        <SharedArtifactFrame>
          <div className="flex min-h-0 flex-1 p-3">
            {/* A block stands in here: the page is the bot's own, its shape unknown until it runs. */}
            <Skeleton className="flex-1 rounded-xl" />
          </div>
        </SharedArtifactFrame>
      </QueryState.Pending>
      <QueryState.Error>
        {(error, retry) =>
          // A 404 opens nothing; so does a 400, an address cut short or mistyped.
          error instanceof AppError && (error.status === 404 || error.status === 400) ? (
            <SharedArtifactFrame>
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState>
                  <EmptyState.Header>
                    <EmptyState.Title>{t('artifacts.shared.notFoundTitle')}</EmptyState.Title>
                    <EmptyState.Description>
                      {t('artifacts.shared.notFound')}
                    </EmptyState.Description>
                  </EmptyState.Header>
                </EmptyState>
              </div>
            </SharedArtifactFrame>
          ) : (
            <RouteError error={error} onRetry={retry} />
          )
        }
      </QueryState.Error>
      <QueryState.Data>
        <SharedArtifactPage slug={slug} />
      </QueryState.Data>
    </QueryState>
  );
}
