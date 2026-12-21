import type { RepositoryRowOption, RepositoryRowValue } from '@oppenheimer/design-system-web';
import { parseRepositoryKey } from '@oppenheimer/frontend-consumer';
import {
  useInstallationRepositoriesFor,
  useInstallations,
  useRepositoryBranchesFor,
} from '@oppenheimer/frontend-consumer/react';
import { toProjectRepositoryRows } from '../lib/project-rows';

/**
 * The project dialog's repositories as its pickers list them: every
 * repository the workspace's installations reach, with the branches of the
 * rows added so far — only those, as on the scope chip: a call per row nobody
 * added is a rate limit spent on nothing.
 *
 * Each installation answers a page, searched on the API as the reader types;
 * the rows already added are read by id, so one off the page keeps its name.
 * Each picker that lists them calls this itself, so it is the component that
 * draws the answer that subscribes to it; the queries are shared, not fetched
 * twice.
 */
export function useProjectRepositoryOptions(rows: readonly RepositoryRowValue[]): {
  options: RepositoryRowOption[];
  loading: boolean;
  error: Error | null;
  retry: () => void;
  /** The typed repository search, for the API to answer. */
  search: (query: string) => void;
  /** How many repositories the page left out. */
  more: number;
  /** One row's typed branch search, by the row's key; `null` when its pane closes. */
  searchBranches: (id: string | null, query: string) => void;
  /** How many branches the page of one row's repository left out, by the row's key. */
  branchesMore: (id: string) => number;
} {
  const installations = useInstallations();
  const picked = rows.flatMap((row) => {
    const ref = parseRepositoryKey(row.id);
    return ref ? [ref] : [];
  });
  const repositories = useInstallationRepositoriesFor(
    (installations.data ?? []).map((installation) => installation.id),
    picked,
  );
  const branches = useRepositoryBranchesFor(picked);

  return {
    options: toProjectRepositoryRows(repositories.repositories, branches.byRepository),
    loading: installations.isPending || repositories.isPending,
    error: installations.error ?? repositories.error,
    retry: installations.error ? () => void installations.refetch() : repositories.retry,
    search: repositories.search,
    more: repositories.more,
    searchBranches: (id, query) =>
      branches.searchBranches(id ? (parseRepositoryKey(id)?.githubRepoId ?? null) : null, query),
    branchesMore: (id) => {
      const ref = parseRepositoryKey(id);
      return ref ? (branches.more.get(ref.githubRepoId) ?? 0) : 0;
    },
  };
}
