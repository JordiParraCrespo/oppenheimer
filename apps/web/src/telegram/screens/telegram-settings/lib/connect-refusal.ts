import { TELEGRAM_ACCOUNTS_MAX } from '@oppenheimer/shared/schemas/telegram';
import type { TFunction } from 'i18next';

/** Why connecting another bot is off: the limit is reached, else no host is paired; undefined when it is on. */
export function connectRefusal(
  counts: { accounts: number; hosts: number },
  t: TFunction,
): string | undefined {
  if (counts.accounts >= TELEGRAM_ACCOUNTS_MAX) {
    return t('settings.telegram.atLimit', { count: TELEGRAM_ACCOUNTS_MAX });
  }
  return counts.hosts === 0 ? t('settings.telegram.noHosts') : undefined;
}
