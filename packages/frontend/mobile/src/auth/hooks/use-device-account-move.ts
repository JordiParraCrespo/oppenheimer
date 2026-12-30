import { useSessionRestore } from '@oppenheimer/frontend-core/react';
import { deviceAccounts } from '../../platform';

/**
 * Move the phone to another of its slots when the app is not acting as an
 * account that the kernel can switch to: an empty slot for Add another
 * account, or, from the welcome screen, back to an account (or to one whose
 * session ended, to sign it in again). The session is then read afresh, and
 * the kernel takes whichever account the phone now holds, or none.
 */
export function useDeviceAccountMove() {
  const session = useSessionRestore({ enabled: false });
  return {
    /** `false` when the phone already holds as many accounts as it may. */
    add: async (): Promise<boolean> => {
      if (!deviceAccounts.beginAdd()) return false;
      await session.refetch();
      return true;
    },
    to: async (slot: string): Promise<void> => {
      deviceAccounts.switchTo(slot);
      await session.refetch();
    },
  };
}
