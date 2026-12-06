import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { ArtifactEntity, ArtifactSummary } from '../../modules/artifacts/artifact.entity';
import { artifactsKeys } from '../artifacts.keys';
import { useDeleteArtifactInBatch, useShareArtifact } from '../artifacts.queries';
import { fakeKernel } from './fake-kernel';

/**
 * Sharing a page. What matters: the answer to a share never puts back an
 * older page than the one already on screen. A bot can replace the page while
 * the share is in flight, and the workspace stream reads the new, unshared
 * page before the share's answer lands; that answer is the old page with a
 * link the replace already closed.
 */

const page = (updatedAt: string, shareSlug: string | null, content: string): ArtifactEntity => ({
  id: 'art-1',
  botId: 'bot-1',
  title: 'Signups',
  format: 'html',
  length: content.length,
  content,
  shareSlug,
  sharedAt: shareSlug ? new Date(updatedAt) : null,
  createdAt: new Date('2026-11-29T10:00:00Z'),
  updatedAt: new Date(updatedAt),
});

function setup(share: (id: string) => Promise<ArtifactEntity>, more: Record<string, unknown> = {}) {
  const app = fakeKernel({ [TOKENS.ArtifactsRepository]: { share, ...more } });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, queryClient };
}

describe('useShareArtifact', () => {
  it('keeps a newer page the stream read while the share was in flight', async () => {
    const shared = page('2026-11-29T10:00:00Z', 'old-link', '<p>v1</p>');
    const { wrapper, queryClient } = setup(vi.fn().mockResolvedValue(shared));
    const revised = page('2026-11-29T10:05:00Z', null, '<p>v2</p>');
    queryClient.setQueryData(artifactsKeys.detail('art-1'), revised);
    queryClient.setQueryData<ArtifactSummary[]>(artifactsKeys.list(), [revised]);
    const { result } = renderHook(() => useShareArtifact(), { wrapper });

    await act(() => result.current.mutateAsync('art-1'));

    expect(queryClient.getQueryData<ArtifactEntity>(artifactsKeys.detail('art-1'))).toMatchObject({
      content: '<p>v2</p>',
      shareSlug: null,
    });
    expect(queryClient.getQueryData<ArtifactSummary[]>(artifactsKeys.list())?.[0]?.shareSlug).toBe(
      null,
    );
  });

  it('shows the link at once when the page is the one that was shared', async () => {
    const before = page('2026-11-29T10:00:00Z', null, '<p>v1</p>');
    const shared = page('2026-11-29T10:00:00Z', 'new-link', '<p>v1</p>');
    const { wrapper, queryClient } = setup(vi.fn().mockResolvedValue(shared));
    queryClient.setQueryData(artifactsKeys.detail('art-1'), before);
    queryClient.setQueryData<ArtifactSummary[]>(artifactsKeys.list(), [before]);
    const { result } = renderHook(() => useShareArtifact(), { wrapper });

    await act(() => result.current.mutateAsync('art-1'));

    expect(queryClient.getQueryData<ArtifactEntity>(artifactsKeys.detail('art-1'))?.shareSlug).toBe(
      'new-link',
    );
    expect(queryClient.getQueryData<ArtifactSummary[]>(artifactsKeys.list())?.[0]?.shareSlug).toBe(
      'new-link',
    );
  });
});

/**
 * A bulk delete drops each card in place and reads the list once at the end.
 * A list read already in flight when a delete lands answers with the page
 * still in it; were it let through, the deleted card would come back and a
 * second delete of it would fail with a 404.
 */
describe('useDeleteArtifactInBatch', () => {
  it('keeps a deleted card gone when an older list read lands after it', async () => {
    const kept = page('2026-11-29T10:00:00Z', null, '<p>a</p>');
    const gone = { ...page('2026-11-29T10:00:00Z', null, '<p>b</p>'), id: 'art-2' };
    const { wrapper, queryClient } = setup(vi.fn(), {
      delete: vi.fn().mockResolvedValue(undefined),
    });
    queryClient.setQueryData<ArtifactSummary[]>(artifactsKeys.list(), [kept, gone]);
    let answer: (rows: ArtifactSummary[]) => void = () => {};
    const staleRead = queryClient
      .fetchQuery({
        queryKey: artifactsKeys.list(),
        queryFn: () =>
          new Promise<ArtifactSummary[]>((resolve) => {
            answer = resolve;
          }),
        staleTime: 0,
      })
      .catch(() => undefined);
    const { result } = renderHook(() => useDeleteArtifactInBatch(), { wrapper });

    await act(() => result.current.mutateAsync('art-2'));
    answer([kept, gone]);
    await staleRead;

    expect(
      queryClient.getQueryData<ArtifactSummary[]>(artifactsKeys.list())?.map((row) => row.id),
    ).toEqual(['art-1']);
  });
});
