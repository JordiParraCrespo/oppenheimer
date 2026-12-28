import type { i18n, TFunction } from 'i18next';

/** Why a host refused to delete a session, in words; one line for a code the console does not know. */
export function closeRefusalReason(code: string, t: TFunction, i18n: i18n): string {
  const key = `errors.byCode.${code}`;
  if (!i18n.exists(key)) return t('sessions.deleteSession.refusedUnknown');
  return i18n.t(key as never) as string;
}
