import { cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useConnectInstallationCallback } from '../screens/onboarding-github/hooks/use-connect-installation-callback';

/**
 * The console never posts a GitHub callback that carries no state it minted:
 * that callback is somebody else's install — a link stopped halfway and
 * forwarded — and posting it would connect their installation here.
 */

const mutate = vi.fn();

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useConnectInstallation: () => ({ mutate, data: undefined, isPending: false, error: null }),
}));

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

const NONCE = 'kX9_mZq-4vR2tY7wB1nC3dE5fG8hJ0kLpQ6sU2xV4yA';

describe('useConnectInstallationCallback', () => {
  it('posts nothing, and says so, for a callback without a state', () => {
    const { result } = renderHook(() => useConnectInstallationCallback(4242, 'abc', undefined));

    expect(mutate).not.toHaveBeenCalled();
    expect(result.current.unstarted).toBe(true);
  });

  it('posts the id, the code and the nonce once when the state is there', () => {
    const { result, rerender } = renderHook(() =>
      useConnectInstallationCallback(4242, 'abc', NONCE),
    );
    rerender();

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      githubInstallationId: 4242,
      code: 'abc',
      state: NONCE,
    });
    expect(result.current.unstarted).toBe(false);
  });

  it('never posts a state twice, in Strict Mode or when a cleared address comes back', () => {
    const { rerender } = renderHook(
      ({ state }: { state?: string }) =>
        useConnectInstallationCallback(state ? 4242 : undefined, state && 'abc', state),
      { initialProps: { state: NONCE as string | undefined }, wrapper: StrictMode },
    );
    rerender({ state: undefined });
    rerender({ state: NONCE });
    expect(mutate).toHaveBeenCalledTimes(1);

    rerender({ state: 'another-nonce' });
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('is quiet on a visit that is not a callback at all', () => {
    const { result } = renderHook(() => useConnectInstallationCallback());

    expect(mutate).not.toHaveBeenCalled();
    expect(result.current.unstarted).toBe(false);
  });

  it('posts nothing for an install request, and says an owner has to approve it', () => {
    // GitHub's return when a member who is not an owner asks for an
    // organization install: a state and a code, but no installation yet.
    const { result } = renderHook(() =>
      useConnectInstallationCallback(undefined, 'abc', NONCE, 'request'),
    );

    expect(mutate).not.toHaveBeenCalled();
    expect(result.current.requested).toBe(true);
    expect(result.current.unstarted).toBe(false);
  });

  it('does not read an install or an update as a request', () => {
    const { result } = renderHook(() =>
      useConnectInstallationCallback(4242, 'abc', NONCE, 'update'),
    );

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(result.current.requested).toBe(false);
  });
});
