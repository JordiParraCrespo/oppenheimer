import { useSyncExternalStore } from 'react';
import { type DeviceAccountsSnapshot, deviceAccounts } from '../../platform';

/** The accounts signed in on this phone and the active one, redrawn when either changes. */
export function useDeviceAccounts(): DeviceAccountsSnapshot {
  return useSyncExternalStore(deviceAccounts.subscribe, deviceAccounts.snapshot);
}
