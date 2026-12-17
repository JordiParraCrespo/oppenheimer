import type { DeviceAccount } from '@oppenheimer/shared';
import { createStore } from 'zustand/vanilla';
import { deviceStorage, tabStorage } from './browser-storage';

/** This tab's account, kept across a reload of the tab and nowhere else. */
export const TAB_ACCOUNT_KEY = 'oppenheimer:account';

/** The account last switched to on this device: where a new tab opens. */
export const DEVICE_LAST_ACCOUNT_KEY = 'oppenheimer:account.last';

/**
 * Why the tab's account changed without the person picking it, said once by
 * the console: the tab's account left the device (signed out in another tab,
 * or its session ended), Log out moved the tab to another account, or a
 * sign-in from Add another account landed.
 */
export type AccountNotice =
  | { kind: 'fell-back'; account: DeviceAccount }
  | { kind: 'signed-out'; account: DeviceAccount }
  | { kind: 'added'; account: DeviceAccount }
  | { kind: 'already-added'; account: DeviceAccount };

export interface ActiveAccountState {
  /**
   * The account this tab acts as: the user id every request names. Before the
   * device's accounts are known it is the tab's stored one, or the device's
   * last, so the persisted cache of that account can be read at once; the
   * boot confirms it against the device's accounts.
   */
  accountId: string | null;
  /** The accounts signed in on this device, as `GET /v1/auth/device-accounts` last answered. */
  accounts: DeviceAccount[];
  notice: AccountNotice | null;
}

export type ActiveAccountStore = typeof activeAccountStore;

/**
 * One per tab, and a module's rather than the container's: the code that keeps
 * device-local state (`accountStorage`) and the API client's headers read it
 * synchronously, outside any component or service, and a tab is one account.
 */
export const activeAccountStore = createStore<ActiveAccountState>(() => ({
  accountId: tabStorage.getItem(TAB_ACCOUNT_KEY) ?? deviceStorage.getItem(DEVICE_LAST_ACCOUNT_KEY),
  accounts: [],
  notice: null,
}));

/** The tab's account now, or null before any is known. */
export function tabAccountId(): string | null {
  return activeAccountStore.getState().accountId;
}
