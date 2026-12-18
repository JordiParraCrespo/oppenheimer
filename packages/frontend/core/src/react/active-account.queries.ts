'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useStore } from 'zustand';
import type { ActiveAccountState } from '../modules/active-account/active-account.state';
import { unsavedInput } from '../modules/active-account/unsaved-input';
import { useOppenheimerApp } from './context';
import { expireSession } from './query-client';

/** The tab's account, the device's accounts, and what the console has to say about a change. */
export function useActiveAccount(): ActiveAccountState {
  return useStore(useOppenheimerApp().activeAccount.store);
}

/**
 * Switch this tab, and no other, to an account signed in on the device. What
 * the switch forgets (every query in flight, the cache, the open streams and
 * sockets) is {@link useActiveAccountSync}'s, so a switch from anywhere (this
 * menu, another tab's sign-out, the API refusing the account) forgets the same.
 */
export function useSwitchAccount(): (userId: string) => void {
  const app = useOppenheimerApp();
  return (userId) => app.activeAccount.switchTo(userId);
}

/**
 * Reads the device's accounts afresh, for the account menu as it opens. Also
 * gives a session from before several accounts were possible a cookie of its
 * own, so Add another account keeps it. A failure keeps the list the tab has.
 */
export function useRefreshDeviceAccounts(): () => void {
  const app = useOppenheimerApp();
  return () => void app.activeAccount.refresh().catch(() => {});
}

/**
 * Mounted once at the app's root. When the tab's account changes, cancels
 * every query in flight and clears the cache before anything renders again:
 * a refetch would draw the previous account's data until it answered, and the
 * session restore that follows unmounts every screen (and with them the live
 * streams and terminal sockets) until the new account is read. Also listens
 * to the device's other tabs: a sign-out of every account there signs this
 * tab out.
 */
export function useActiveAccountSync(): void {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();

  // Synchronises the cache with the tab's account, a store outside React.
  useEffect(
    () =>
      app.activeAccount.store.subscribe((state, previous) => {
        if (previous.accountId === null || state.accountId === previous.accountId) return;
        // On app start the account is settled inside the session restore,
        // whose own `reconcileCacheOwner` keeps or drops the restored cache.
        if (!app.auth.store.getState().isAuthenticated) return;
        void queryClient.cancelQueries();
        queryClient.clear();
      }),
    [app, queryClient],
  );

  // Listens to the device's other tabs over a BroadcastChannel.
  useEffect(
    () => app.activeAccount.listen(() => expireSession(app, queryClient)),
    [app, queryClient],
  );
}

/**
 * Tells a switch of account that this editor holds text saved nowhere yet, so
 * the switch asks before discarding it (`unsavedInput.any()`).
 */
export function useUnsavedInput(dirty: boolean): void {
  // Registers with the unsaved-input registry, a store outside React.
  useEffect(() => (dirty ? unsavedInput.register(() => true) : undefined), [dirty]);
}
