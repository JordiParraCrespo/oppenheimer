import {
  type ProjectEntity,
  parseRepositoryKey,
  startRepositories,
} from '@oppenheimer/frontend-consumer';
import {
  useInstallationRepositoriesFor,
  useInstallations,
  useRefreshInstallations,
  useStartInstallation,
} from '@oppenheimer/frontend-consumer/react';
import { useManageRepositoryAccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { repositoriesStatusOf } from '../lib/start-session';

/**
 * The repositories a session can start from, as the chip takes them: the
 * project's at once, then the ones the workspace's GitHub installations reach
 * as they load, searched on the API as the reader types. `access` is the way
 * to grant the app more of them on GitHub.
 */
export function useStartRepositories(project: ProjectEntity | undefined) {
  const installations = useInstallations();
  // The repository picked from a search, read by id once the search moves on.
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const pickedRef = pickedKey ? parseRepositoryKey(pickedKey) : null;
  const reachable = useInstallationRepositoriesFor(
    (installations.data ?? []).map((installation) => installation.id),
    pickedRef ? [pickedRef] : [],
  );
  const access = useManageRepositoryAccess(useStartInstallation(), useRefreshInstallations());

  return {
    access,
    choices: {
      repositories: project ? startRepositories(project, reachable.repositories) : [],
      repositoriesStatus: repositoriesStatusOf([installations, reachable]),
      repositoriesMore: reachable.more,
      onRepositoriesSearch: reachable.search,
      onRepositoryPicked: setPickedKey,
      onManageRepositories: access.onManage,
    },
  };
}
