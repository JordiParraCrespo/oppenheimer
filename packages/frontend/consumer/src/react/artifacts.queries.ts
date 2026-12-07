'use client';

import { useQuery, useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import { type QueryClient, type UseQueryOptions, useQueryClient } from '@tanstack/react-query';
import type { ArtifactEntity, ArtifactSummary, SharedArtifact } from '../modules/artifacts';
import { artifactsKeys } from './artifacts.keys';
import { useConsumerApp } from './context';
import { mutation } from './mutation';

/**
 * The workspace's artifacts, for a read that draws no loading of its own:
 * the count beside Plan's Artifacts row. `select` narrows it to what the
 * reader draws; `enabled` keeps it quiet while Artifacts is switched off.
 */
export function useArtifacts<TData = ArtifactSummary[]>(
  options?: Omit<UseQueryOptions<ArtifactSummary[], Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<ArtifactSummary[], Error, TData>({ ...useArtifactListQuery(), ...options });
}

/** The workspace's artifacts, last changed first, under a Suspense `QueryState`: the gallery. */
export function useSuspenseArtifacts() {
  return useSuspenseQuery<ArtifactSummary[], Error>(useArtifactListQuery());
}

/** The artifacts read, for every hook over it: the key and the fetch, once. Not in the barrel. */
function useArtifactListQuery() {
  const app = useConsumerApp();
  return { queryKey: artifactsKeys.list(), queryFn: () => app.artifacts.findAll() };
}

/**
 * One artifact with its page, under the viewer's Suspense `QueryState`. Read
 * again whenever the reader comes back to it, since a bot may have replaced
 * the page meanwhile.
 */
export function useSuspenseArtifact(id: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<ArtifactEntity, Error>({
    queryKey: artifactsKeys.detail(id),
    queryFn: () => app.artifacts.findOne(id),
    refetchOnMount: 'always',
  });
}

/**
 * What a public link opens, under the public page's Suspense `QueryState`.
 * Read by anyone, signed in or not; never retried on a 404, which is the
 * link's answer, not a failure.
 */
export function useSuspenseSharedArtifact(slug: string) {
  const app = useConsumerApp();
  return useSuspenseQuery<SharedArtifact, Error>({
    queryKey: artifactsKeys.shared(slug),
    queryFn: () => app.artifacts.findShared(slug),
  });
}

/** Writes an artifact the API answered into the page's read and the list's row. */
function writeArtifact(queryClient: QueryClient, artifact: ArtifactEntity): void {
  queryClient.setQueryData(artifactsKeys.detail(artifact.id), artifact);
  queryClient.setQueryData<ArtifactSummary[]>(artifactsKeys.list(), (list) =>
    list?.map((row) =>
      row.id === artifact.id
        ? { ...row, shareSlug: artifact.shareSlug, sharedAt: artifact.sharedAt }
        : row,
    ),
  );
}

/**
 * Opens a page's public link; the page and its card read it at once, unless
 * the page on screen is already newer: a bot's replace can land while the
 * share is in flight, and the stream reads the new, unshared page before this
 * answer, which is the old page with a link the replace closed. Both are read
 * again after, so the screen settles on what the server holds.
 */
export const useShareArtifact = mutation<ArtifactEntity, string>({
  run: (app, id) => app.artifacts.share(id),
  update: (queryClient, artifact) => {
    const current = queryClient.getQueryData<ArtifactEntity>(artifactsKeys.detail(artifact.id));
    if (!current || artifact.updatedAt >= current.updatedAt) writeArtifact(queryClient, artifact);
    return queryClient.invalidateQueries({ queryKey: artifactsKeys.all });
  },
});

/** Closes a page's public link; the page and its card lose it at once. */
export const useUnshareArtifact = mutation<void, string>({
  run: (app, id) => app.artifacts.unshare(id),
  update: (queryClient, _result, id) => {
    const current = queryClient.getQueryData<ArtifactEntity>(artifactsKeys.detail(id));
    if (current) writeArtifact(queryClient, { ...current, shareSlug: null, sharedAt: null });
    return queryClient.invalidateQueries({ queryKey: artifactsKeys.all });
  },
});

/** What a delete does to the cache: the artifact leaves the list, and its page is forgotten. */
function removeArtifact(queryClient: QueryClient, id: string): void {
  queryClient.setQueryData<ArtifactSummary[]>(artifactsKeys.list(), (list) =>
    list?.filter((artifact) => artifact.id !== id),
  );
  queryClient.removeQueries({ queryKey: artifactsKeys.detail(id) });
}

/** Deletes an artifact: it leaves the list at once, then the list is read again. */
export const useDeleteArtifact = mutation<void, string>({
  run: (app, id) => app.artifacts.delete(id),
  update: (queryClient, _result, id) => {
    removeArtifact(queryClient, id);
    return queryClient.invalidateQueries({ queryKey: artifactsKeys.list() });
  },
});

/**
 * Deletes one artifact of a bulk delete: it leaves the list at once, with no
 * read of the list after each. A gallery deleting up to the workspace's 200
 * side by side would otherwise read the list once per page and run into the
 * API's rate limit. A list read already in flight is cancelled first, so its
 * older answer cannot bring the card back; once the batch settles,
 * `useRefreshArtifacts` reads the list once.
 */
export const useDeleteArtifactInBatch = mutation<void, string>({
  run: (app, id) => app.artifacts.delete(id),
  update: async (queryClient, _result, id) => {
    await queryClient.cancelQueries({ queryKey: artifactsKeys.list() });
    removeArtifact(queryClient, id);
  },
});

/** Reads the artifacts list again: once, after a bulk delete settles. */
export function useRefreshArtifacts(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: artifactsKeys.list() });
}
