import { useActiveAccount, useOppenheimerApp } from '@oppenheimer/frontend-core/react';
import { useEffect } from 'react';
import { notifyNotice } from '../../forms/lib/notify-notice';

const TOAST = {
  added: 'accountAdded',
  'already-added': 'accountAlreadyAdded',
  'fell-back': 'accountFellBack',
  'signed-out': 'accountSignedOut',
} as const;

/**
 * Says once which account the tab is on when it changed without the person
 * picking it from the menu: a sign-in from Add another account, or the tab's
 * account leaving the device. The notice is a store outside React, cleared as
 * it is shown.
 */
export function useAccountNotice(): void {
  const app = useOppenheimerApp();
  const { notice } = useActiveAccount();

  useEffect(() => {
    if (!notice) return;
    notifyNotice(TOAST[notice.kind], { email: notice.account.email });
    app.activeAccount.dismissNotice();
  }, [app, notice]);
}
