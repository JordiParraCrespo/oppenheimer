import { WHATSAPP_ACCOUNTS_MAX } from '@oppenheimer/shared/schemas/whatsapp';
import type { TFunction } from 'i18next';

/** Why linking another number is off: the limit is reached, else no host is paired; undefined when it is on. */
export function linkRefusal(
  counts: { accounts: number; hosts: number },
  t: TFunction,
): string | undefined {
  if (counts.accounts >= WHATSAPP_ACCOUNTS_MAX) {
    return t('settings.whatsapp.atLimit', { count: WHATSAPP_ACCOUNTS_MAX });
  }
  return counts.hosts === 0 ? t('settings.whatsapp.noHosts') : undefined;
}
