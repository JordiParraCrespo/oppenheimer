import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkSessionPicker } from '../dialogs/task/task-sessions-row/link-session-picker';

/**
 * Link existing reads the workspace's sessions. A regression drew a first
 * read that failed as rows still loading, for good: nothing said it failed
 * and nothing asked again.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const link = vi.hoisted(() => ({ mutate: vi.fn(), reset: vi.fn(), error: null as Error | null }));

// The sessions read is the real query over a fake service; the rest is not under test.
vi.mock('@oppenheimer/frontend-consumer/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-consumer/react')>()),
  useHosts: () => ({ data: new Map() }),
  useProject: () => ({ data: { name: 'Mobile' }, isError: false }),
  useLinkTaskSession: () => ({ ...link, isPending: false }),
}));

vi.mock('../dialogs/task/task-sessions-row/session-age', () => ({ SessionAge: () => null }));

afterEach(() => {
  cleanup();
  link.mutate.mockClear();
  link.reset.mockClear();
  link.error = null;
});

const session = (id: string, name: string) => ({
  id,
  name,
  projectId: 'p-1',
  hostId: null,
  agent: 'codex',
  createdAt: new Date(),
});

const task = { id: 't-1', projectId: 'p-1', status: 'todo', sessions: [] } as unknown as TaskEntity;

function open(findAll: () => Promise<unknown[]>) {
  const read = vi.fn(findAll);
  const app = { container: { get: () => ({ findAll: read }) } } as unknown as OppenheimerApp;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <LinkSessionPicker task={task} />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'tasks.dialog.linkExisting' }));
  return { read, queryClient };
}

const search = () => screen.getByRole<HTMLInputElement>('combobox');
const busy = () => document.querySelector('[aria-busy]');

describe('LinkSessionPicker when the sessions cannot be read', () => {
  it('says so, and Retry reads them again without losing the search', async () => {
    let answer: (rows: unknown[]) => void = () => {};
    const { read } = open(() => Promise.reject(new Error('network down')));

    const retry = await screen.findByRole('button', { name: 'common.retry' });
    expect(screen.getByRole('alert').textContent).toContain('sessions.sidebar.loadFailed');
    expect(busy()).toBeNull();
    expect(screen.queryByText('tasks.link.empty')).toBeNull();

    fireEvent.change(search(), { target: { value: 'login' } });
    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    fireEvent.click(retry);

    // While it is asked again it is loading, not failed: no second Retry to press.
    await waitFor(() => expect(busy()).not.toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);

    answer([session('s-1', 'fix the login'), session('s-2', 'bump the deps')]);
    expect(await screen.findByText('fix the login')).toBeTruthy();
    expect(screen.queryByText('bump the deps')).toBeNull();
    expect(search().value).toBe('login');
    expect(link.mutate).not.toHaveBeenCalled();
  });

  it('keeps a failed link apart from a failed read', async () => {
    link.error = new Error('refused');
    const { read } = open(() => Promise.reject(new Error('network down')));

    await screen.findByRole('button', { name: 'common.retry' });
    expect(screen.getAllByRole('alert')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'common.dismiss' }));
    expect(link.reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert').textContent).toContain('sessions.sidebar.loadFailed');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('draws an answer with no sessions as empty, with nothing to retry', async () => {
    open(() => Promise.resolve([]));

    expect(await screen.findByText('tasks.link.empty')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'common.retry' })).toBeNull();
  });

  it('keeps the rows it has when a later read fails, and says so beside them', async () => {
    const { read, queryClient } = open(() => Promise.resolve([session('s-1', 'fix the login')]));
    await screen.findByText('fix the login');

    read.mockRejectedValue(new Error('network down'));
    await act(() => queryClient.refetchQueries());

    expect((await screen.findByRole('alert')).textContent).toContain('sessions.sidebar.loadFailed');
    expect(screen.getByText('fix the login')).toBeTruthy();
  });
});
