import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { sessionEntity } from '../../testing';
import { useAdoptDeviceMutes, useSetSessionsMuted } from '../session-mutes.queries';
import { sessionsKeys } from '../sessions.keys';
import { useSessions } from '../sessions.queries';
import { fakeKernel } from './fake-kernel';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
const ACCOUNT = 'account-1';
activeAccountStore.setState({ accountId: ACCOUNT });

function setup(service: { setMuted?: unknown; findAll?: unknown }) {
  const app = fakeKernel({ [TOKENS.SessionsService]: service });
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

const refused = (status: number) => Object.assign(new Error(`refused ${status}`), { status });

/**
 * The mute lived in one browser's localStorage, so another browser, a phone,
 * the extension and the CLI went on reminding about a session the person had
 * muted. It is the API's now; what a browser kept before is handed over once.
 */
describe('a mute kept on this browser before the API held it', () => {
  it('is handed to the API once, and only an id the API could not take for now stays', async () => {
    localStorage.setItem(
      `${ACCOUNT}:oppenheimer.sessions.muted`,
      JSON.stringify(['s-1', 'gone', 'flaky']),
    );
    const setMuted = vi.fn(async (id: string, _muted: boolean) => {
      if (id === 'gone') throw refused(404);
      if (id === 'flaky') throw refused(503);
      return sessionEntity({ id, muted: true });
    });
    const { wrapper } = setup({ setMuted, findAll: vi.fn().mockResolvedValue([]) });

    renderHook(() => useAdoptDeviceMutes('org-1'), { wrapper });
    await waitFor(() =>
      expect(localStorage.getItem(`${ACCOUNT}:oppenheimer.sessions.muted`)).toBe(
        JSON.stringify(['flaky']),
      ),
    );
    expect(setMuted.mock.calls.map(([id, muted]) => [id, muted]).sort()).toEqual([
      ['flaky', true],
      ['gone', true],
      ['s-1', true],
    ]);

    // Once per page: a second mount (another screen, StrictMode) sends nothing again.
    renderHook(() => useAdoptDeviceMutes('org-1'), { wrapper });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(setMuted).toHaveBeenCalledTimes(3);
  });

  // Regression: once per page, so a second account's adoption on the same page
  // was skipped, or its write after a switch landed on the other account.
  it('is handed over once per account, each from its own key', async () => {
    const other = 'account-2';
    localStorage.setItem(`${other}:oppenheimer.sessions.muted`, JSON.stringify(['b-1']));
    const setMuted = vi.fn(async (id: string) => sessionEntity({ id, muted: true }));
    const { wrapper } = setup({ setMuted, findAll: vi.fn().mockResolvedValue([]) });

    activeAccountStore.setState({ accountId: other });
    const { rerender } = renderHook(({ org }) => useAdoptDeviceMutes(org), {
      wrapper,
      initialProps: { org: undefined as string | undefined },
    });
    expect(setMuted).not.toHaveBeenCalled();
    rerender({ org: 'org-2' });

    await waitFor(() =>
      expect(localStorage.getItem(`${other}:oppenheimer.sessions.muted`)).toBeNull(),
    );
    expect(setMuted.mock.calls.map(([id]) => id)).toEqual(['b-1']);
    activeAccountStore.setState({ accountId: ACCOUNT });
  });
});

describe('a hand-over the tab switches account during', () => {
  // Regression: the requests queued after the switch went out as the next
  // account, were answered 404 (not its sessions), and the first account's
  // mutes were dropped as if their sessions were gone.
  it('sends nothing more as the next account, and keeps what it did not send', async () => {
    const first = 'account-3';
    const ids = ['m-1', 'm-2', 'm-3', 'm-4', 'm-5', 'm-6'];
    localStorage.setItem(`${first}:oppenheimer.sessions.muted`, JSON.stringify(ids));
    const answers: (() => void)[] = [];
    const setMuted = vi.fn(
      (id: string) =>
        new Promise((resolve) => answers.push(() => resolve(sessionEntity({ id, muted: true })))),
    );
    const { wrapper } = setup({ setMuted, findAll: vi.fn().mockResolvedValue([]) });

    activeAccountStore.setState({ accountId: first });
    renderHook(() => useAdoptDeviceMutes('org-3'), { wrapper });
    await waitFor(() => expect(setMuted).toHaveBeenCalled());
    const sentBefore = setMuted.mock.calls.length;
    activeAccountStore.setState({ accountId: ACCOUNT });
    for (const answer of answers.splice(0)) answer();

    await waitFor(() =>
      expect(
        JSON.parse(localStorage.getItem(`${first}:oppenheimer.sessions.muted`) ?? '[]'),
      ).toEqual(ids.slice(sentBefore)),
    );
    expect(setMuted).toHaveBeenCalledTimes(sentBefore);
  });
});

describe('useSetSessionsMuted', () => {
  it('takes a muted session out of the reminders at the click, before the API answers', async () => {
    const quiet = sessionEntity({
      id: 's-1',
      state: 'idle',
      unattended: { key: 'unattended:s-1:act:4', since: new Date(), afterMinutes: 10 },
    });
    let answer: (() => void) | undefined;
    const setMuted = vi.fn(
      (id: string, muted: boolean) =>
        new Promise((resolve) => {
          answer = () => resolve(sessionEntity({ id, muted, unattended: null }));
        }),
    );
    const findAll = vi.fn().mockResolvedValue([quiet]);
    const { wrapper, queryClient } = setup({ setMuted, findAll });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() => expect(findAll).toHaveBeenCalled());
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() }).length).toBe(1),
    );
    const { result } = renderHook(() => useSetSessionsMuted(), { wrapper });

    act(() => result.current.mutate({ ids: ['s-1'], muted: true }));
    await waitFor(() => {
      const [[, rows]] = queryClient.getQueriesData<(typeof quiet)[]>({
        queryKey: sessionsKeys.lists(),
      });
      expect(rows?.[0]).toMatchObject({ muted: true, unattended: null });
    });
    answer?.();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  // Regression: a refused mute stayed on screen until a re-read succeeded, so
  // an outage that refused the write and the re-read left a mute the API never
  // took, its reminder hidden.
  it('puts a refused mute back at once, even when the re-read fails too', async () => {
    const quiet = sessionEntity({
      id: 's-1',
      state: 'idle',
      unattended: { key: 'unattended:s-1:act:4', since: new Date(), afterMinutes: 10 },
    });
    const findAll = vi.fn().mockResolvedValueOnce([quiet]).mockRejectedValue(refused(503));
    const setMuted = vi.fn(async () => {
      throw refused(503);
    });
    const { wrapper, queryClient } = setup({ setMuted, findAll });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() })[0]?.[1]).toBeDefined(),
    );
    const { result } = renderHook(() => useSetSessionsMuted(), { wrapper });

    act(() => result.current.mutate({ ids: ['s-1'], muted: true }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.failed).toEqual(['s-1']);
    const [[, rows]] = queryClient.getQueriesData<(typeof quiet)[]>({
      queryKey: sessionsKeys.lists(),
    });
    expect(rows?.[0]).toMatchObject({ muted: false, unattended: { key: 'unattended:s-1:act:4' } });
  });

  // Regression: an unmute chosen while a mute was still pending snapshotted the
  // mute's guess, so when both were refused (and the re-read too) the row was
  // put back muted, its reminder hidden, though the API took neither.
  it('puts back what the API confirmed when a mute and the unmute after it are both refused', async () => {
    const quiet = sessionEntity({
      id: 's-1',
      state: 'idle',
      unattended: { key: 'unattended:s-1:act:4', since: new Date(), afterMinutes: 10 },
    });
    const findAll = vi.fn().mockResolvedValueOnce([quiet]).mockRejectedValue(refused(503));
    let refuseMute: (() => void) | undefined;
    const setMuted = vi.fn((_id: string, muted: boolean) =>
      muted
        ? new Promise((_resolve, reject) => {
            refuseMute = () => reject(refused(503));
          })
        : Promise.reject(refused(503)),
    );
    const { wrapper, queryClient } = setup({ setMuted, findAll });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() })[0]?.[1]).toBeDefined(),
    );
    const mute = renderHook(() => useSetSessionsMuted(), { wrapper }).result;
    const unmute = renderHook(() => useSetSessionsMuted(), { wrapper }).result;

    act(() => mute.current.mutate({ ids: ['s-1'], muted: true }));
    await waitFor(() => expect(refuseMute).toBeDefined());
    act(() => unmute.current.mutate({ ids: ['s-1'], muted: false }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    act(() => refuseMute?.());
    await waitFor(() => expect(unmute.current.isSuccess).toBe(true));
    expect(unmute.current.data?.failed).toEqual(['s-1']);
    const [[, rows]] = queryClient.getQueriesData<(typeof quiet)[]>({
      queryKey: sessionsKeys.lists(),
    });
    expect(rows?.[0]).toMatchObject({ muted: false, unattended: { key: 'unattended:s-1:act:4' } });
  });

  // Regression: an unmute's answer went to the detail only, so when the list's
  // re-read failed the sidebar and the Inbox kept the guess, its reminder gone.
  it("draws an unmute's answer on the lists too, even when the re-read fails", async () => {
    const muted = sessionEntity({ id: 's-1', state: 'idle', muted: true, unattended: null });
    const reminder = { key: 'unattended:s-1:act:4', since: new Date(), afterMinutes: 10 };
    const findAll = vi.fn().mockResolvedValueOnce([muted]).mockRejectedValue(refused(503));
    const setMuted = vi.fn(async (id: string) =>
      sessionEntity({ id, state: 'idle', muted: false, unattended: reminder }),
    );
    const { wrapper, queryClient } = setup({ setMuted, findAll });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() })[0]?.[1]).toBeDefined(),
    );
    const { result } = renderHook(() => useSetSessionsMuted(), { wrapper });

    act(() => result.current.mutate({ ids: ['s-1'], muted: false }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const [[, rows]] = queryClient.getQueriesData<(typeof muted)[]>({
      queryKey: sessionsKeys.lists(),
    });
    expect(rows?.[0]).toMatchObject({ muted: false, unattended: { key: 'unattended:s-1:act:4' } });
  });

  it('keeps a mute that landed when the unmute after it is refused', async () => {
    const quiet = sessionEntity({ id: 's-1', state: 'idle' });
    const findAll = vi.fn().mockResolvedValueOnce([quiet]).mockRejectedValue(refused(503));
    let landMute: (() => void) | undefined;
    const setMuted = vi.fn((id: string, muted: boolean) =>
      muted
        ? new Promise((resolve) => {
            landMute = () => resolve(sessionEntity({ id, muted: true, unattended: null }));
          })
        : Promise.reject(refused(503)),
    );
    const { wrapper, queryClient } = setup({ setMuted, findAll });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() })[0]?.[1]).toBeDefined(),
    );
    const mute = renderHook(() => useSetSessionsMuted(), { wrapper }).result;
    const unmute = renderHook(() => useSetSessionsMuted(), { wrapper }).result;

    act(() => mute.current.mutate({ ids: ['s-1'], muted: true }));
    await waitFor(() => expect(landMute).toBeDefined());
    act(() => unmute.current.mutate({ ids: ['s-1'], muted: false }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    act(() => landMute?.());
    await waitFor(() => expect(unmute.current.isSuccess).toBe(true));
    const [[, rows]] = queryClient.getQueriesData<(typeof quiet)[]>({
      queryKey: sessionsKeys.lists(),
    });
    expect(rows?.[0]?.muted).toBe(true);
  });

  // Regression: a bulk mute recorded what landed only once every row had
  // answered, so an unmute of a row that had landed, refused while another row
  // was pending, put that row back unmuted though the API had muted it.
  it('keeps a row a bulk mute landed when its unmute is refused while the bulk still runs', async () => {
    const findAll = vi
      .fn()
      .mockResolvedValueOnce(['s-1', 's-2'].map((id) => sessionEntity({ id, state: 'idle' })))
      .mockRejectedValue(refused(503));
    let landSecond: (() => void) | undefined;
    const setMuted = vi.fn((id: string, muted: boolean) => {
      if (!muted) return Promise.reject(refused(503));
      if (id === 's-1')
        return Promise.resolve(sessionEntity({ id, muted: true, unattended: null }));
      return new Promise((resolve) => {
        landSecond = () => resolve(sessionEntity({ id, muted: true, unattended: null }));
      });
    });
    const { wrapper, queryClient } = setup({ setMuted, findAll });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() })[0]?.[1]).toBeDefined(),
    );
    const bulk = renderHook(() => useSetSessionsMuted(), { wrapper }).result;
    const one = renderHook(() => useSetSessionsMuted(), { wrapper }).result;

    act(() => bulk.current.mutate({ ids: ['s-1', 's-2'], muted: true }));
    await waitFor(() => expect(landSecond).toBeDefined());
    act(() => one.current.mutate({ ids: ['s-1'], muted: false }));
    await waitFor(() => expect(one.current.isSuccess).toBe(true));
    expect(one.current.data?.failed).toEqual(['s-1']);
    const [[, rows]] = queryClient.getQueriesData<{ id: string; muted: boolean }[]>({
      queryKey: sessionsKeys.lists(),
    });
    expect(rows?.find((row) => row.id === 's-1')?.muted).toBe(true);
    act(() => landSecond?.());
    await waitFor(() => expect(bulk.current.isSuccess).toBe(true));
  });

  // Regression: a mute then an unmute went out at once, so a slow mute could
  // reach the API after the unmute and leave the session muted against the
  // reader's last choice, on every device.
  it('sends a mute and an unmute in the order chosen, and keeps the last choice', async () => {
    const quiet = sessionEntity({ id: 's-1', state: 'idle' });
    const calls: string[] = [];
    let answerMute: (() => void) | undefined;
    const setMuted = vi.fn((id: string, muted: boolean) => {
      calls.push(`start ${muted}`);
      if (muted) {
        return new Promise((resolve) => {
          answerMute = () => {
            calls.push('end true');
            resolve(sessionEntity({ id, muted: true }));
          };
        });
      }
      calls.push('end false');
      return Promise.resolve(sessionEntity({ id, muted: false }));
    });
    const { wrapper, queryClient } = setup({
      setMuted,
      findAll: vi.fn().mockResolvedValue([quiet]),
    });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() })[0]?.[1]).toBeDefined(),
    );
    const mute = renderHook(() => useSetSessionsMuted(), { wrapper }).result;
    const unmute = renderHook(() => useSetSessionsMuted(), { wrapper }).result;

    act(() => mute.current.mutate({ ids: ['s-1'], muted: true }));
    await waitFor(() => expect(calls).toEqual(['start true']));
    act(() => unmute.current.mutate({ ids: ['s-1'], muted: false }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(calls).toEqual(['start true']);

    act(() => answerMute?.());
    await waitFor(() => expect(unmute.current.isSuccess).toBe(true));
    expect(calls).toEqual(['start true', 'end true', 'start false', 'end false']);
    const [[, rows]] = queryClient.getQueriesData<(typeof quiet)[]>({
      queryKey: sessionsKeys.lists(),
    });
    expect(rows?.[0]?.muted).toBe(false);
  });

  // Regression: a bulk mute took a session's place in line only when its
  // throttled write began, so the fifth row's later unmute went first and the
  // bulk mute, landing after it, left that session muted.
  it('keeps the order chosen for a row a bulk mute has not reached yet', async () => {
    const ids = ['s-1', 's-2', 's-3', 's-4', 's-5'];
    const calls: string[] = [];
    const answers: (() => void)[] = [];
    const setMuted = vi.fn((id: string, muted: boolean) => {
      calls.push(`${id} ${muted}`);
      if (!muted) return Promise.resolve(sessionEntity({ id, muted: false }));
      return new Promise((resolve) => {
        answers.push(() => resolve(sessionEntity({ id, muted: true })));
      });
    });
    const { wrapper, queryClient } = setup({
      setMuted,
      findAll: vi.fn().mockResolvedValue(ids.map((id) => sessionEntity({ id, state: 'idle' }))),
    });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueriesData({ queryKey: sessionsKeys.lists() })[0]?.[1]).toBeDefined(),
    );
    const bulk = renderHook(() => useSetSessionsMuted(), { wrapper }).result;
    const one = renderHook(() => useSetSessionsMuted(), { wrapper }).result;

    act(() => bulk.current.mutate({ ids, muted: true }));
    await waitFor(() => expect(calls).toHaveLength(4));
    act(() => one.current.mutate({ ids: ['s-5'], muted: false }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(calls).not.toContain('s-5 false');

    for (let answered = 0; answered < ids.length; answered++) {
      await waitFor(() => expect(answers.length).toBeGreaterThan(answered));
      act(() => answers[answered]());
    }
    await waitFor(() => expect(one.current.isSuccess).toBe(true));
    expect(calls.indexOf('s-5 true')).toBeLessThan(calls.indexOf('s-5 false'));
    const [[, rows]] = queryClient.getQueriesData<{ id: string; muted: boolean }[]>({
      queryKey: sessionsKeys.lists(),
    });
    expect(rows?.find((row) => row.id === 's-5')?.muted).toBe(false);
  });

  // Regression: a mute re-read everything under `sessions`, so the Browser
  // tab's preview minted a new ticket and its page reloaded under the person.
  it('re-reads the lists and the muted rows, never a session preview', async () => {
    const setMuted = vi.fn(async (id: string, muted: boolean) => sessionEntity({ id, muted }));
    const { wrapper, queryClient } = setup({ setMuted, findAll: vi.fn().mockResolvedValue([]) });
    const preview = sessionsKeys.preview('s-1', 3000, 1);
    queryClient.setQueryData(preview, { url: 'https://preview/1' });
    const { result } = renderHook(() => useSetSessionsMuted(), { wrapper });

    act(() => result.current.mutate({ ids: ['s-1'], muted: true }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(queryClient.getQueryState(preview)?.isInvalidated).toBe(false);
  });
});
