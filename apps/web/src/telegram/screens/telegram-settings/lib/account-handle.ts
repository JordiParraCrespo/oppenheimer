import type { TelegramAccountEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/** A bot's `@username`, or that it is not checked yet while it first connects. */
export function accountHandle(
  account: Pick<TelegramAccountEntity, 'username' | 'status'>,
  t: TFunction,
): string | null {
  if (account.username) return `@${account.username}`;
  return account.status === 'connecting' ? t('settings.telegram.notCheckedYet') : null;
}
