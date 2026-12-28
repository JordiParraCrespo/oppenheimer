import { cloudProviderLabel, type SessionEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/**
 * The row's tooltip, first match wins: what to do about a delete the host
 * refused, what a delete under way waits on, or that a cloud session opens at
 * its vendor. Any other row has none.
 */
export function sessionRowHint(session: SessionEntity, t: TFunction): string | undefined {
  if (session.closeRefusal) return t('sessions.sidebar.notDeletedHint');
  if (session.isClosing) return t('sessions.sidebar.deletingHint');
  if (session.cloud) {
    return t('sessions.sidebar.openAtVendor', {
      vendor: cloudProviderLabel(session.cloud.provider),
    });
  }
  return undefined;
}
