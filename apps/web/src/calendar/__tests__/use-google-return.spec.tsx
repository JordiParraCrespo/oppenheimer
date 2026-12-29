import { cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGoogleReturn } from '../screens/google-calendar-return/hooks/use-google-return';

/**
 * Google's code and state are single-use: they are posted once for the screen,
 * whatever the address does after. What breaks this: a second POST from Strict
 * Mode's remount, a re-render or the same address coming back, which fails and
 * says the account was not connected when it was.
 */

const mutate = vi.fn();
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useConnectGoogleCalendar: () => ({ mutate }),
}));

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

type Params = { code?: string; state?: string; error?: string };
const open = (params: Params) =>
  renderHook((props: Params) => useGoogleReturn(props), {
    initialProps: params,
    wrapper: StrictMode,
  });

describe('useGoogleReturn', () => {
  it('posts the code once, whatever the address does next', () => {
    const { rerender } = open({ code: 'c', state: 's' });
    rerender({ code: 'c', state: 's' });
    rerender({});
    rerender({ code: 'c', state: 's' });
    rerender({ code: 'c2', state: 's2' });
    expect(mutate.mock.calls).toEqual([[{ code: 'c', state: 's' }]]);
  });

  it('waits for both the code and the state', () => {
    const { rerender } = open({ code: 'c' });
    expect(mutate).not.toHaveBeenCalled();
    rerender({ code: 'c', state: 's' });
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('posts nothing when Google refused', () => {
    open({ code: 'c', state: 's', error: 'access_denied' });
    expect(mutate).not.toHaveBeenCalled();
  });
});
