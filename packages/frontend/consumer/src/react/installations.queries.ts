'use client';

import { useQueries, useQuery } from '@oppenheimer/frontend-core/react';
import {
  keepPreviousData,
  skipToken,
  type UseQueryOptions,
  type UseQueryResult,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import type {
  BranchEntity,
  InstallationCallback,
  InstallationEntity,
  InstallationListPage,
  InstallationStart,
  RepositoryEntity,
} from '../modules/installations/installation.entity';
import type { RepositoryRef } from '../modules/installations/repository-key';
import { useConsumerApp } from './context';
import { installationsKeys } from './installations.keys';
import { mutation } from './mutation';
import { useSettledSearch } from './picker-search';

/**
 * The GitHub App installations this workspace has connected.
 *
 * An empty list means "not connected yet", which is a real answer the
 * onboarding step renders. It never means "this deployment has no App" — that
 * is the `github_app` capability, and the two are read separately so a missing
 * App cannot be mistaken for a reader who has not installed one.
 */
export function useInstallations(
  options?: Omit<UseQueryOptions<InstallationEntity[], Error>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();

  return useQuery({
    queryKey: installationsKeys.list(),
    queryFn: () => app.installations.findAll(),
    ...options,
  });
}

/** What the connect step posts: the three values GitHub puts on its install redirect. */
export type ConnectInstallationVariables = InstallationCallback;

/**
 * Start a GitHub App install. A mutation, fired from a click, because every
 * call is a write — minting on render would put one in Redis for every paint
 * of a button nobody pressed. Nothing is cached: the state is spent on the way
 * back.
 */
export const useStartInstallation = mutation<InstallationStart, void>({
  run: (app) => app.installations.startInstall(),
});

/**
 * Read the installations and their repositories again: for a console tab the
 * reader returns to after connecting an install in another one, whose cache
 * knows nothing of it.
 */
export function useRefreshInstallations() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: installationsKeys.all });
  };
}

/**
 * The list is invalidated on success because the step that called this renders
 * straight off it — without that, a reader who has just connected is told they
 * have not.
 */
export const useConnectInstallation = mutation<InstallationEntity, ConnectInstallationVariables>({
  run: (app, callback) => app.installations.connect(callback),
  invalidates: () => [installationsKeys.lists()],
});

/** A picker's page: the repositories from each installation, the branches of each repository. */
const REPOSITORY_OPTIONS_LIMIT = 50;
const BRANCH_OPTIONS_LIMIT = 100;

/**
 * The first page of the repositories one installation can reach, with how
 * many it covers in all (`total`): the onboarding's count.
 */
export function useInstallationRepositories(
  installationId: string | undefined,
  options?: Omit<
    UseQueryOptions<InstallationListPage<RepositoryEntity>, Error>,
    'queryKey' | 'queryFn'
  >,
) {
  const app = useConsumerApp();

  return useQuery({
    queryKey: installationsKeys.repositoryPage(installationId, ''),
    queryFn: installationId
      ? () => app.installations.repositories(installationId, { limit: REPOSITORY_OPTIONS_LIMIT })
      : skipToken,
    ...options,
  });
}

/**
 * The branches of several repositories at once; a one-repository picker passes
 * a one-element array. `useQueries` because the selection's length changes.
 * Each answer is the first page, the default branch first; `searchBranches`
 * hands one repository's typed search to the API, and `more` says, by
 * repository, how many branches the page left out.
 *
 * `combine` is keyed on which repositories are asked for, not on the array
 * that names them: callers build that array in render, an inline `combine`
 * re-runs each time, and the `Map` it returns cannot be structurally shared, so
 * every memo keyed on `byRepository` would miss. (A plain array is shared, which
 * is why `useInstallationRepositoriesFor` needs none of this.)
 */
export function useRepositoryBranchesFor(repositories: readonly RepositoryRef[]) {
  const app = useConsumerApp();
  const [searched, setSearched] = useState<number | null>(null);
  const { term, search } = useSettledSearch();
  const asked = repositories.map((repository) => repository.githubRepoId).join(',');

  const combine = useCallback(
    (results: UseQueryResult<InstallationListPage<BranchEntity>>[]) => {
      const ids = asked ? asked.split(',').map(Number) : [];
      const answered = results.flatMap((result, index) => {
        const id = ids[index];
        return result.data && id !== undefined
          ? ([[id, result.data]] as [number, InstallationListPage<BranchEntity>][])
          : [];
      });
      return {
        /** Branches by `githubRepoId`, holding only the repositories that answered. */
        byRepository: new Map(answered.map(([id, page]) => [id, page.items])),
        /** By `githubRepoId`, how many branches the page left out. */
        more: new Map(
          answered.map(([id, page]) => [id, Math.max(0, page.total - page.items.length)]),
        ),
        isPending: results.some((result) => result.isPending),
        /** A read that failed, so a picker says so rather than drawing an empty list. */
        error: results.find((result) => result.error)?.error ?? null,
        /** Asks again for the repositories whose read failed. */
        retry: () => {
          for (const result of results) if (result.error) void result.refetch();
        },
      };
    },
    [asked],
  );

  const branches = useQueries({
    queries: repositories.map((repository) => {
      const q = repository.githubRepoId === searched ? term : '';
      return {
        queryKey: installationsKeys.branchPage(
          repository.installationId,
          repository.githubRepoId,
          q,
        ),
        queryFn: () =>
          app.installations.branches(repository.installationId, repository.githubRepoId, {
            ...(q ? { q } : {}),
            limit: BRANCH_OPTIONS_LIMIT,
          }),
        placeholderData: keepPreviousData,
      };
    }),
    combine,
  });

  return {
    ...branches,
    /** One repository's typed branch search, or `null` and `''` when its pane closes. */
    searchBranches: (githubRepoId: number | null, text: string) => {
      setSearched(githubRepoId);
      search(text);
    },
  };
}

/**
 * A workspace may have the App installed on more than one account — a personal
 * one and an organisation's — and the picker is one list rather than one per
 * account. Each row carries the installation it came from: a repository is
 * named by the pair (`repository-key.ts`).
 *
 * Each installation answers its first page, searched on the API as the reader
 * types (`search`); `more` is how many the pages left out. The repositories
 * the picker already holds (`picked`) are read by id beside the pages, so one
 * off the page still names itself on the chip and in the rows; their reads
 * count in `isPending`, `error` and `retry` with the pages'.
 */
export function useInstallationRepositoriesFor(
  installationIds: readonly string[],
  picked: readonly RepositoryRef[] = [],
) {
  const app = useConsumerApp();
  const { term, search } = useSettledSearch();

  const pages = useQueries({
    queries: installationIds.map((installationId) => ({
      queryKey: installationsKeys.repositoryPage(installationId, term),
      queryFn: () =>
        app.installations.repositories(installationId, {
          ...(term ? { q: term } : {}),
          limit: REPOSITORY_OPTIONS_LIMIT,
        }),
      placeholderData: keepPreviousData,
    })),
    combine: (results) => ({
      repositories: results.flatMap((result, index) => {
        const installationId = installationIds[index];
        if (!result.data || !installationId) return [];
        return result.data.items.map((repository) => ({ repository, installationId }));
      }),
      more: results.reduce(
        (sum, result) =>
          sum + (result.data ? Math.max(0, result.data.total - result.data.items.length) : 0),
        0,
      ),
      isPending: results.some((result) => result.isPending),
      // The first failure, so a picker can say the list did not load rather
      // than show the repositories that did as if they were all of them.
      error: results.find((result) => result.error)?.error ?? null,
      retry: () => {
        for (const result of results) if (result.error) void result.refetch();
      },
    }),
  });

  const namedBy = new Map<string, number[]>();
  for (const ref of picked) {
    if (!installationIds.includes(ref.installationId)) continue;
    namedBy.set(ref.installationId, [...(namedBy.get(ref.installationId) ?? []), ref.githubRepoId]);
  }
  const named = useQueries({
    queries: [...namedBy].map(([installationId, ids]) => ({
      queryKey: installationsKeys.repositoriesNamed(
        installationId,
        [...ids].sort((a, b) => a - b).join(','),
      ),
      queryFn: () => app.installations.repositories(installationId, { ids, limit: ids.length }),
    })),
    combine: (results) => results,
  });

  const shown = new Set(
    pages.repositories.map(
      ({ repository, installationId }) => `${installationId}:${repository.githubRepoId}`,
    ),
  );
  const held = [...namedBy.keys()].flatMap((installationId, index) =>
    (named[index]?.data?.items ?? [])
      .filter((repository) => !shown.has(`${installationId}:${repository.githubRepoId}`))
      .map((repository) => ({ repository, installationId })),
  );

  // A picked repository off the page that cannot be read is still in the form: the picker says so,
  // rather than dropping it from the rows where it would be inspected or removed. A read whose
  // repositories the page holds anyway neither waits nor fails the picker.
  const offPage = [...namedBy].map(([installationId, ids]) =>
    ids.some((id) => !shown.has(`${installationId}:${id}`)),
  );
  const needed = named.filter((_, index) => offPage[index]);
  const namedFailed = needed.filter((result) => result.error && !result.data);
  return {
    ...pages,
    repositories: held.length ? [...pages.repositories, ...held] : pages.repositories,
    isPending: pages.isPending || needed.some((result) => result.isPending),
    error: pages.error ?? namedFailed[0]?.error ?? null,
    retry: () => {
      pages.retry();
      for (const result of namedFailed) void result.refetch();
    },
    search,
  };
}
