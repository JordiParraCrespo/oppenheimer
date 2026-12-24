import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { WatchRepositorySearch } from './watch-repository-search';
import { WatchedRepositories } from './watched-repositories';
import { WatchedRepositoriesSkeleton } from './watched-repositories-skeleton';

/**
 * Settings → Watched repositories: the one place the queue's Watching scope
 * is set. The title and its line, Watch repositories on the right — a
 * search over every repository the installations reach — then a row per
 * watched one, read under Suspense.
 */
export function WatchedRepositoriesSettingsScreen() {
  const { t } = useTranslation();
  return (
    <>
      <SettingsTitle title={t('settings.repositories.title')} action={<WatchRepositorySearch />} />
      <QueryState>
        <QueryState.Pending>
          <WatchedRepositoriesSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('pullRequests.watch.loadFailed')} />
        <QueryState.Data>
          <WatchedRepositories />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
