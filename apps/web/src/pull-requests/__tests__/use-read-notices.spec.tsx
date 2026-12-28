import type { UnreadableRepository } from '@oppenheimer/frontend-consumer';
import { cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReadNotices } from '../screens/pull-request-analytics/hooks/use-read-notices';

/**
 * A read's gaps are said once. What breaks this: a toast on every refetch
 * that still cannot read the same thing, or silence when a gap comes back.
 */

const notify = vi.hoisted(() => vi.fn());
vi.mock('@oppenheimer/frontend-web', () => ({ notifyNotice: notify }));

afterEach(cleanup);

it('says the same gaps once, and again once they closed and came back', () => {
  const gaps = () => [{ what: 'reviews', refusal: 'rate_limited' }] as UnreadableRepository[];
  const { rerender } = renderHook(({ unreadable }) => useReadNotices(unreadable), {
    initialProps: { unreadable: undefined as UnreadableRepository[] | undefined },
    wrapper: StrictMode,
  });
  expect(notify).not.toHaveBeenCalled();
  rerender({ unreadable: gaps() });
  rerender({ unreadable: gaps() });
  expect(notify.mock.calls).toEqual([['pullRequestsSlowedDown']]);
  rerender({ unreadable: [] });
  rerender({ unreadable: gaps() });
  expect(notify).toHaveBeenCalledTimes(2);
});
