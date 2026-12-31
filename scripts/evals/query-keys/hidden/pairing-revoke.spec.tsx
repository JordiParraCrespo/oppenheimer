import type { UseMutationResult } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { HostPairingToken } from '../../modules/hosts/host.entity';
import { hostsKeys as keys } from '../hosts.keys';
import * as entry from '../index';
import { sessionsKeys } from '../sessions.keys';
import { exported, invalidated, setup } from './_eval-harness';

type Revoke = (options?: {
  onSuccess?: (...args: unknown[]) => unknown;
}) => UseMutationResult<void, Error, string>;

const token: HostPairingToken = { id: 'token-1', expiresAt: new Date(0), redeemedHostId: null };

function arrange() {
  const hosts = {
    revokePairing: vi.fn(async () => undefined),
    pairings: vi.fn(async () => []),
    pair: vi.fn(async () => {
      throw new Error('a pairing token was minted');
    }),
  };
  const { queryClient, wrapper } = setup({ [TOKENS.HostsRepository]: hosts });
  queryClient.setQueryData(keys.list(), []);
  queryClient.setQueryData(keys.pairingDetail('laptop'), { id: 'token-2' });
  queryClient.setQueryData(keys.pairingList(), [token]);
  queryClient.setQueryData(sessionsKeys.list(), []);
  return { hosts, queryClient, wrapper };
}

async function revoke(onSuccess = vi.fn()) {
  const arranged = arrange();
  const useRevokePairing = exported<Revoke>(entry, 'useRevokePairing');
  const { result } = renderHook(() => useRevokePairing({ onSuccess }), {
    wrapper: arranged.wrapper,
  });
  act(() => result.current.mutate('token-1'));
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  return { ...arranged, onSuccess };
}

describe('pairing-revoke', () => {
  it('exports useRevokePairing from the react entry', () => {
    expect(typeof exported(entry, 'useRevokePairing')).toBe('function');
  });

  it('revokes the token it was asked to', async () => {
    const { hosts } = await revoke();
    expect(hosts.revokePairing).toHaveBeenCalledWith('token-1');
  });

  it('no longer trusts the list that holds the revoked token', async () => {
    const { queryClient } = await revoke();
    const left = queryClient.getQueryData<HostPairingToken[]>(keys.pairingList());
    expect(invalidated(queryClient, keys.pairingList()) || left?.length === 0).toBe(true);
  });

  it("still runs a caller's onSuccess: the dialog closes itself there", async () => {
    const { onSuccess } = await revoke();
    expect(onSuccess).toHaveBeenCalled();
  });

  it('leaves the token on screen alone: refreshing a pairing detail would mint one', async () => {
    const { queryClient, hosts } = await revoke();
    expect(invalidated(queryClient, keys.pairingDetail('laptop'))).toBe(false);
    expect(queryClient.getQueryData(keys.pairingDetail('laptop'))).toBeDefined();
    expect(hosts.pair).not.toHaveBeenCalled();
  });

  it("invalidates the narrowest keys, not the hosts or another feature's cache", async () => {
    const { queryClient } = await revoke();
    expect(invalidated(queryClient, keys.list())).toBe(false);
    expect(invalidated(queryClient, sessionsKeys.list())).toBe(false);
  });
});
