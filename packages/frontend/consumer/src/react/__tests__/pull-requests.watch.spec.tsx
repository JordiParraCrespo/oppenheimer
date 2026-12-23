import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { useSetRepositoryWatch } from '../pull-requests.queries';
import { fakeKernel } from './fake-kernel';

describe('useSetRepositoryWatch', () => {
  // Breaks if the order is kept per hook: the picker and Settings' list are
  // two hooks over one repository, and a slow watch from one could reach the
  // API after the unwatch clicked in the other.
  it('sends one repository’s writes in the order asked, from any hook, and holds up no other', async () => {
    const sent: string[] = [];
    const answers: (() => void)[] = [];
    const setWatching = vi.fn(({ githubRepoId }: { githubRepoId: number }, watching: boolean) => {
      sent.push(`${githubRepoId} ${watching}`);
      return new Promise<void>((resolve) => answers.push(resolve));
    });
    const app = fakeKernel({ [TOKENS.PullRequestsRepository]: { setWatching } });
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
    const picker = renderHook(() => useSetRepositoryWatch(), { wrapper }).result;
    const list = renderHook(() => useSetRepositoryWatch(), { wrapper }).result;
    const repository = (githubRepoId: number) => ({ installationId: 'inst', githubRepoId });

    act(() => picker.current.mutate({ repository: repository(1), watching: true }));
    act(() => list.current.mutate({ repository: repository(1), watching: false }));
    act(() => list.current.mutate({ repository: repository(2), watching: false }));
    await waitFor(() => expect(sent).toEqual(['1 true', '2 false']));

    act(() => answers[0]());
    await waitFor(() => expect(sent).toEqual(['1 true', '2 false', '1 false']));
  });
});
