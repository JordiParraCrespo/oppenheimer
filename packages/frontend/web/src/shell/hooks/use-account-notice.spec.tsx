import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAccountNotice } from './use-account-notice';

const kernel = vi.hoisted(() => ({
  notice: null as null | { kind: string; account: { email: string } },
  app: { activeAccount: { dismissNotice: vi.fn() } },
  notifyNotice: vi.fn(),
}));
vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useOppenheimerApp: () => kernel.app,
  useActiveAccount: () => ({ notice: kernel.notice }),
}));
vi.mock('../../forms', () => ({ notifyNotice: kernel.notifyNotice }));

beforeEach(() => vi.clearAllMocks());

/** Breaks if one switch of account is said twice, or the next one, the same again, not at all. */
it('says each notice once and clears it, one already there at mount included', () => {
  const added = { kind: 'added', account: { email: 'a@example.com' } };
  kernel.notice = added;
  const { rerender } = renderHook(() => useAccountNotice());
  act(() => rerender());
  expect(kernel.notifyNotice.mock.calls).toEqual([['accountAdded', { email: 'a@example.com' }]]);
  expect(kernel.app.activeAccount.dismissNotice).toHaveBeenCalledOnce();

  kernel.notice = null;
  rerender();
  kernel.notice = added;
  rerender();
  expect(kernel.notifyNotice).toHaveBeenCalledTimes(2);
});
